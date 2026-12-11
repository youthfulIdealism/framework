import { z } from "zod/v4";
import { Types } from "mongoose";
import { geojson_latitude, geojson_longitude, z_mongodb_id } from "./mongoose_schema_from_zod.js";
import { find_loops } from './zod_loop_seperator.js';
export function query_validator_from_zod(zod_definition, mode = 'server') {
    let loops = find_loops(zod_definition);
    let retval = {
        limit: z.coerce.number().int().optional(),
        cursor: z_mongodb_id.optional(),
        sort_order: z.enum(['ascending', 'descending']).optional(),
        advanced_query: z.string().optional(),
        text_search: z.string().optional(),
    };
    let object_filters = parse_object(zod_definition._zod.def, '', loops, mode);
    for (let filter of object_filters) {
        retval[filter.path.slice(1)] = filter.filter;
    }
    retval.sort = z.enum(object_filters.filter(ele => ele.sortable).map(ele => ele.path.slice(1))).optional();
    return z.object(retval).strict();
}
function parse_any(zod_definition, prefix, loop_detector, mode = 'server') {
    switch (zod_definition._zod.def.type) {
        case "enum":
            return parse_enum(zod_definition._zod.def, prefix, mode);
        case "string":
            return parse_string(prefix, mode);
        case "number":
        case "int":
            return parse_number(prefix, mode);
        case "object":
            return parse_object(zod_definition._zod.def, prefix, loop_detector, mode);
        case "boolean":
            return parse_boolean(prefix, mode);
        case "date":
            return parse_date(prefix, mode);
        case "array":
            return parse_array(zod_definition._zod.def, prefix, loop_detector, mode);
        case "union":
            return parse_union(zod_definition._zod.def, prefix, loop_detector, mode);
        case "custom":
            if (!zod_definition.meta()) {
                throw new Error(`could not find custom parser in the magic value dictionary`);
            }
            let { framework_override_type } = zod_definition.meta();
            if (framework_override_type === 'mongodb_id') {
                return parse_mongodb_id(prefix, mode);
            }
            else if (framework_override_type === 'geojson') {
                return parse_geojson(prefix, mode);
            }
            else {
                throw new Error(`could not find custom parser for ${framework_override_type} in the magic value dictionary`);
            }
        case "default":
            return parse_any(zod_definition._zod.def.innerType, prefix, loop_detector, mode);
        case "optional":
            return parse_any(zod_definition._zod.def.innerType, prefix, loop_detector, mode);
        case "nullable":
            return parse_nullable(zod_definition._zod.def.innerType, prefix, loop_detector, mode);
        default:
            return [];
    }
}
function parse_array(def, prefix, loop_detector, mode) {
    let simple_children = ['enum', 'string', 'number', 'int', 'boolean'];
    if (simple_children.includes(def.element._zod.def.type)) {
        return parse_any(def.element, prefix, loop_detector, mode).filter(ele => ele.path == prefix);
    }
    else if (def.element._zod.def.type === 'custom') {
        if (!def.element.meta()) {
            return [];
        }
        let { framework_override_type } = def.element.meta();
        if (framework_override_type === 'mongodb_id') {
            return parse_mongodb_id(prefix, mode).filter(ele => ele.path == prefix);
        }
    }
    return [];
}
function parse_object(def, prefix, loop_detector, mode) {
    if (loop_detector.has(def)) {
        return [];
    }
    let retval = [];
    for (let [key, value] of Object.entries(def.shape)) {
        let filters = parse_any(value, `${prefix}.${key}`, loop_detector, mode);
        retval.push(...filters);
    }
    return retval;
}
function flatten_union_options(options) {
    return options.flatMap(option => option._zod.def.type === 'union' ? flatten_union_options(option._zod.def.options) : [option]);
}
function merge_type_filters_by_path(filters) {
    let by_path = new Map();
    for (let filter of filters) {
        let existing = by_path.get(filter.path);
        if (!existing) {
            by_path.set(filter.path, filter);
        }
        else {
            by_path.set(filter.path, {
                path: filter.path,
                filter: existing.filter.or(filter.filter),
                sortable: existing.sortable && filter.sortable,
            });
        }
    }
    return Array.from(by_path.values());
}
function parse_union(def, prefix, loop_detector, mode) {
    let options = flatten_union_options(def.options);
    let simple_children = ['enum', 'string', 'number', 'int', 'boolean'];
    let filter_queue = options.slice().filter(ele => simple_children.includes(ele._zod.def.type));
    let complex_children = ['object'];
    let complex_entries = options.slice().filter(ele => complex_children.includes(ele._zod.def.type));
    let complex_filters = merge_type_filters_by_path(complex_entries.flatMap(ele => parse_any(ele, prefix, loop_detector, mode)));
    if (filter_queue.length === 0) {
        return complex_filters;
    }
    let simple_children_validator = filter_queue.shift();
    for (let filter of filter_queue) {
        simple_children_validator = simple_children_validator.or(filter);
    }
    return [
        {
            path: prefix,
            filter: simple_children_validator.optional(),
            sortable: true,
        },
        ...complex_filters
    ];
}
function parse_string(prefix, mode) {
    let array_parser = mode === 'client' ? z.array(z.string()) : z.string().transform(val => val.split(',').filter(ele => ele.length > 0));
    let exists_parser = mode === 'client' ? z.boolean() : z.stringbool();
    return [
        {
            path: prefix,
            filter: z.string().optional(),
            sortable: true,
        },
        {
            path: prefix + '_ne',
            filter: z.string().optional(),
            sortable: false,
        },
        {
            path: prefix + '_exists',
            filter: exists_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_gt',
            filter: z.string().optional(),
            sortable: false,
        },
        {
            path: prefix + '_lt',
            filter: z.string().optional(),
            sortable: false,
        },
        {
            path: prefix + '_search',
            filter: z.string().optional(),
            sortable: false,
        },
        {
            path: prefix + '_in',
            filter: array_parser.optional(),
            sortable: false,
        },
    ];
}
function parse_enum(definition, prefix, mode) {
    let array_parser = mode === 'client' ? z.array(z.enum(definition.entries)) : z.string().transform(val => val.split(',').filter(ele => ele.length > 0));
    let exists_parser = mode === 'client' ? z.boolean() : z.stringbool();
    return [
        {
            path: prefix,
            filter: z.enum(definition.entries).optional(),
            sortable: true,
        },
        {
            path: prefix + '_ne',
            filter: z.enum(definition.entries).optional(),
            sortable: false,
        },
        {
            path: prefix + '_exists',
            filter: exists_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_in',
            filter: array_parser.optional(),
            sortable: false,
        },
    ];
}
function parse_boolean(prefix, mode) {
    let boolean_parser = mode === 'client' ? z.boolean() : z.stringbool();
    return [
        {
            path: prefix,
            filter: boolean_parser.optional(),
            sortable: true,
        },
        {
            path: prefix + '_ne',
            filter: boolean_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_exists',
            filter: boolean_parser.optional(),
            sortable: false,
        },
    ];
}
function parse_number(prefix, mode) {
    let number_parser = mode === 'client' ? z.number() : z.coerce.number();
    let exists_parser = mode === 'client' ? z.boolean() : z.stringbool();
    return [
        {
            path: prefix,
            filter: number_parser.optional(),
            sortable: true,
        },
        {
            path: prefix + '_ne',
            filter: number_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_exists',
            filter: exists_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_gt',
            filter: number_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_gte',
            filter: number_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_lt',
            filter: number_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_lte',
            filter: number_parser.optional(),
            sortable: false,
        },
    ];
}
function parse_date(prefix, mode) {
    let date_parser = mode === 'client' ? z.date() : z.coerce.date();
    let exists_parser = mode === 'client' ? z.boolean() : z.stringbool();
    return [{
            path: prefix,
            filter: date_parser.optional(),
            sortable: true,
        },
        {
            path: prefix + '_ne',
            filter: date_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_exists',
            filter: exists_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_gt',
            filter: date_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_lt',
            filter: date_parser.optional(),
            sortable: false,
        }];
}
function parse_mongodb_id(prefix, mode) {
    let cast_to_object_id = mode === 'server';
    let array_parser = mode === 'client'
        ? z.array(z_mongodb_id)
        : z.string().transform((val) => {
            let ids = val.split(',').filter(ele => ele.length > 0);
            return cast_to_object_id ? ids.map(ele => new Types.ObjectId(ele)) : ids;
        });
    let object_id_filter = cast_to_object_id ? z_mongodb_id.transform(val => new Types.ObjectId(val)).optional() : z_mongodb_id.optional();
    let exists_parser = mode === 'client' ? z.boolean() : z.stringbool();
    return [
        {
            path: prefix,
            filter: object_id_filter,
            sortable: true,
        },
        {
            path: prefix + '_ne',
            filter: object_id_filter,
            sortable: false,
        },
        {
            path: prefix + '_exists',
            filter: exists_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_gt',
            filter: object_id_filter,
            sortable: false,
        },
        {
            path: prefix + '_lt',
            filter: object_id_filter,
            sortable: false,
        },
        {
            path: prefix + '_in',
            filter: array_parser.optional(),
            sortable: false,
        },
    ];
}
const geojson_near_validator = z.object({
    longitude: geojson_longitude,
    latitude: geojson_latitude,
    max_distance: z.number().nonnegative().optional(),
    min_distance: z.number().nonnegative().optional(),
}).strict().refine(near => near.max_distance === undefined || near.min_distance === undefined || near.min_distance <= near.max_distance, {
    message: 'min_distance must not be greater than max_distance'
});
function parse_geojson(prefix, mode) {
    let exists_parser = mode === 'client' ? z.boolean() : z.stringbool();
    let near_parser = mode === 'client'
        ? geojson_near_validator
        : z.string().transform((val, ctx) => {
            try {
                return JSON.parse(val);
            }
            catch (err) {
                ctx.issues.push({ code: 'custom', message: `${prefix.slice(1)}_near must be a JSON object`, input: val });
                return z.NEVER;
            }
        }).pipe(geojson_near_validator).transform(near => {
            let retval = { $geometry: { type: 'Point', coordinates: [near.longitude, near.latitude] } };
            if (near.max_distance !== undefined) {
                retval.$maxDistance = near.max_distance;
            }
            if (near.min_distance !== undefined) {
                retval.$minDistance = near.min_distance;
            }
            return retval;
        });
    return [
        {
            path: prefix + '_exists',
            filter: exists_parser.optional(),
            sortable: false,
        },
        {
            path: prefix + '_near',
            filter: near_parser.optional(),
            sortable: false,
        },
    ];
}
function parse_nullable(inner_type, prefix, loop_detector, mode = 'server') {
    let inner = parse_any(inner_type, prefix, loop_detector, mode);
    for (let ele of inner) {
        if ([`${prefix}`, `${prefix}_ne`, `${prefix}_in`].includes(ele.path)) {
            ele.filter = ele.filter.nullable();
        }
    }
    return inner;
}
//# sourceMappingURL=query_validator_from_zod.js.map