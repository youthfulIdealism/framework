import { z } from "zod/v4";
const wrapper_types = ['optional', 'nullable', 'default', 'prefault', 'nonoptional', 'readonly', 'catch'];
export function omit_fields_by_client_access(zod_definition, client_access_types) {
    return transform(zod_definition, new Set(client_access_types), new Map());
}
export function get_client_access_types(zod_definition) {
    let results = [];
    let current = zod_definition;
    while (current) {
        let client_access = z.globalRegistry.get(current)?.framework_client_access;
        if (client_access) {
            results.push(client_access);
        }
        if (!wrapper_types.includes(current._zod.def.type)) {
            break;
        }
        current = current._zod.def.innerType;
    }
    return results;
}
export function find_client_access_warnings(zod_definition) {
    let warnings = [];
    walk_for_warnings(zod_definition, '', [], new Set(), warnings);
    return warnings;
}
function walk_for_warnings(zod_definition, path, ancestor_access, in_progress, warnings) {
    let current = zod_definition;
    while (wrapper_types.includes(current._zod.def.type)) {
        current = current._zod.def.innerType;
    }
    let def = current._zod.def;
    switch (def.type) {
        case "object": {
            if (in_progress.has(current)) {
                return;
            }
            in_progress.add(current);
            for (let [key, value] of Object.entries(def.shape)) {
                let field_path = path.length > 0 ? `${path}.${key}` : key;
                let access = get_client_access_types(value);
                if (ancestor_access.length > 0) {
                    for (let access_type of ['immutable', 'readonly']) {
                        if (access.includes(access_type) && !ancestor_access.some(ancestor => ancestor.includes(access_type))) {
                            warnings.push(`"${field_path}" is ${access_type}, but it's inside a field that isn't ${access_type}. Updating the outer field replaces it entirely, which will erase "${field_path}". Consider making the outer field ${access_type} instead.`);
                        }
                    }
                }
                if (access.includes('readonly') && !value.safeParse(undefined).success) {
                    warnings.push(`"${field_path}" is readonly but isn't optional. Readonly fields are removed from POST requests, so creating a document will fail unless the server sets "${field_path}" itself. Consider adding .optional() or .default().`);
                }
                walk_for_warnings(value, field_path, [...ancestor_access, access], in_progress, warnings);
            }
            in_progress.delete(current);
            break;
        }
        case "array":
            walk_for_warnings(def.element, `${path}[]`, ancestor_access, in_progress, warnings);
            break;
        case "record":
            walk_for_warnings(def.valueType, `${path}{}`, ancestor_access, in_progress, warnings);
            break;
        case "union":
            for (let option of def.options) {
                walk_for_warnings(option, path, ancestor_access, in_progress, warnings);
            }
            break;
        case "lazy":
            walk_for_warnings(def.getter(), path, ancestor_access, in_progress, warnings);
            break;
        default:
            break;
    }
}
function transform(zod_definition, client_access_types, memo) {
    if (memo.has(zod_definition)) {
        return memo.get(zod_definition);
    }
    let def = zod_definition._zod.def;
    let result;
    switch (def.type) {
        case "object": {
            let object_def = def;
            let original_shape = object_def.shape;
            let new_shape = {};
            for (let [key, value] of Object.entries(original_shape)) {
                if (get_client_access_types(value).some(client_access => client_access_types.has(client_access))) {
                    continue;
                }
                let transformed;
                Object.defineProperty(new_shape, key, {
                    get: () => transformed ??= transform(value, client_access_types, memo),
                    enumerable: true,
                    configurable: true,
                });
            }
            result = clone(zod_definition, { ...object_def, shape: new_shape });
            break;
        }
        case "array": {
            let array_def = def;
            result = clone(zod_definition, { ...array_def, element: transform(array_def.element, client_access_types, memo) });
            break;
        }
        case "record": {
            let record_def = def;
            result = clone(zod_definition, { ...record_def, valueType: transform(record_def.valueType, client_access_types, memo) });
            break;
        }
        case "union": {
            let union_def = def;
            result = clone(zod_definition, { ...union_def, options: union_def.options.map(option => transform(option, client_access_types, memo)) });
            break;
        }
        case "lazy": {
            let lazy_def = def;
            result = clone(zod_definition, { ...lazy_def, getter: () => transform(lazy_def.getter(), client_access_types, memo) });
            break;
        }
        default: {
            if (wrapper_types.includes(def.type)) {
                let wrapper_def = def;
                result = clone(zod_definition, { ...wrapper_def, innerType: transform(wrapper_def.innerType, client_access_types, memo) });
            }
            else {
                result = zod_definition;
            }
            break;
        }
    }
    memo.set(zod_definition, result);
    return result;
}
function clone(zod_definition, def) {
    return z.core.clone(zod_definition, def, { parent: true });
}
//# sourceMappingURL=omit_fields_by_client_access.js.map