import { QueryWithHelpers } from "mongoose";
import escapeStringRegexp from 'escape-string-regexp';

export let complex_query_map = {
    '_gt': '$gt',
    '_lt': '$lt',
    '_gte': '$gte',
    '_lte': '$lte',
    '_ne': '$ne',
    '_exists': '$exists',
    /*'_starts_with': (key, value) => {
        return new RegExp('^' + escapeRegExp(value))
    },
    '_ends_with': (key, value) => {
        return new RegExp(escapeRegExp(value) + '$')
    },*/
    '_in': '$in',
    '_search': (val: string) => {
        return { $regex: new RegExp(escapeStringRegexp(val)), $options: 'i' }
    },
    // the value is already in $near's format by the time it gets here (see parse_geojson in query_validator_from_zod.ts)
    '_near': (val: any) => {
        return { $near: val }
    },
}

// mongoDB only accepts one $near per query, and won't accept a $near nested inside of an $or (or a
// $nor/$not/$elemMatch, which the framework doesn't generate). Since the simple query and the advanced
// query can each contain a $near, check the combined query so that the client gets a 400 instead of a
// planner error from mongoDB.
export function find_near_query_error(find: any): string | undefined {
    let near_count = 0;
    let near_inside_or = false;

    let walk = (value: any, inside_or: boolean) => {
        if(Array.isArray(value)){
            for(let entry of value){ walk(entry, inside_or); }
            return;
        }
        if(typeof value !== 'object' || value === null){ return; }
        // don't walk into ObjectIds, Dates, RegExps, etc.
        if(Object.getPrototypeOf(value) !== Object.prototype){ return; }

        for(let [key, child] of Object.entries(value)){
            if(key === '$near'){
                near_count++;
                if(inside_or){ near_inside_or = true; }
                continue;
            }
            walk(child, inside_or || key === '$or');
        }
    }
    walk(find, false);

    if(near_count > 1){ return 'only one _near / $near filter can be used per query.'; }
    if(near_inside_or){ return '$near cannot be used inside of an $or.'; }
    return undefined;
}

export let query_meta_map = {
    'limit': true,
    'cursor': true,
    'sort': true,
    'sort_order': true,
    //'projection': true,
    'advanced_query': true,
    'text_search': true,
}

export function convert_null(query_object: any){
    for(let [key, value] of Object.entries(query_object)){
        if(value === 'null'){
            query_object[key] = null;
        }
    }
    return query_object;
}

export function query_object_to_mongodb_query(query_object: { [key: string]: string | null }){
    let retval = {} as any;

    for(let [key, value] of Object.entries(query_object)){
        // full-text search across the collection's text index (see mongoose_schema_from_zod)
        if(key === 'text_search'){
            if(value !== undefined && value !== null){ retval.$text = { $search: value }; }
            continue;
        }
        if(Object.keys(query_meta_map).includes(key)){ continue; }
        let complex_suffix = Object.keys(complex_query_map).find(ele => key.endsWith(ele)) as keyof typeof complex_query_map;
        if (complex_suffix) {
            let modified_key = key.slice(0, -complex_suffix.length);

            if (!retval[modified_key]) { retval[modified_key] = {} as any; }
            if(typeof complex_query_map[complex_suffix] === 'string') { retval[modified_key][complex_query_map[complex_suffix]] = value }
            else {
                retval[modified_key] = { ...retval[modified_key], ...complex_query_map[complex_suffix](value) }
            }
        } else {
            retval[key] = value;
        }
    }

    return retval;
}

export function query_object_to_mongodb_limits(query: QueryWithHelpers<any, any>, query_object: any, max_limit = 100) {
    if (query_object.sort) {
        let sort = {} as any;
        sort[query_object.sort] = query_object.sort_order ? query_object.sort_order : 'ascending';
        query = query.sort(sort)
    }

    if (query_object.sort_order && !query_object.sort) {
        query = query.sort({ '_id': query_object.sort_order })
    }

    if (query_object.limit) {
        query = query.limit(Math.min(Number.parseInt(query_object.limit), max_limit));
    } else {
        query = query.limit(max_limit);
    }

    if (query_object.cursor) {
        if ((query_object.sort === '_id' || query_object.sort === undefined)  && query_object.sort_order === 'descending') {
            query = query.sort({ '_id': 'descending' });
            query = query.lt('_id', query_object.cursor);
        } else {
            query = query.sort({ '_id': 'ascending' });
            query = query.gt('_id', query_object.cursor);
        }
    }

    return query;
} 