import { z } from "zod/v4"

// wrapper types whose inner schema is in def.innerType. framework_client_access can be set on any layer
// of the wrapper chain (e.g. z_readonly(z.string()).optional() or z_readonly(z.string().optional())).
const wrapper_types = ['optional', 'nullable', 'default', 'prefault', 'nonoptional', 'readonly', 'catch'];

/**
 * Returns a copy of zod_definition where every object field (at any depth: nested objects, array elements,
 * record values, union options, wrapped types and recursive schemas) whose framework_client_access is one
 * of client_access_types is removed. Leaf validators are reused as-is so their own metadata
 * (e.g. mongodb_id) is untouched.
 */
export function omit_fields_by_client_access<T extends z.ZodType>(zod_definition: T, client_access_types: string[]): T {
    return transform(zod_definition, new Set(client_access_types), new Map()) as T;
}

/**
 * Every framework_client_access set anywhere along the wrapper chain of a validator.
 */
export function get_client_access_types(zod_definition: z.core.$ZodType): string[] {
    let results: string[] = [];
    let current: z.core.$ZodType | undefined = zod_definition;
    while(current){
        let client_access = (z.globalRegistry.get(current) as any)?.framework_client_access;
        if(client_access){ results.push(client_access); }
        if(!wrapper_types.includes(current._zod.def.type)){ break; }
        current = (current._zod.def as z.core.$ZodOptionalDef).innerType;
    }
    return results;
}

/**
 * Finds uses of z_readonly / z_immutable that probably don't do what the developer expects, returning one
 * message per problem:
 * - an immutable field inside a field that isn't immutable, and a readonly field inside a field that isn't
 *   readonly: PUT replaces the whole outer field, so the stripped inner field gets erased instead of protected.
 * - a readonly field that isn't optional: it's stripped from POST, so creating a document would fail.
 */
export function find_client_access_warnings(zod_definition: z.core.$ZodType): string[] {
    let warnings: string[] = [];
    walk_for_warnings(zod_definition, '', [], new Set(), warnings);
    return warnings;
}

// ancestor_access holds the client access types of each enclosing field. in_progress holds the object defs on
// the current path, so recursive schemas are only walked once.
function walk_for_warnings(zod_definition: z.core.$ZodType, path: string, ancestor_access: string[][], in_progress: Set<z.core.$ZodType>, warnings: string[]): void {
    let current = zod_definition;
    while(wrapper_types.includes(current._zod.def.type)){
        current = (current._zod.def as z.core.$ZodOptionalDef).innerType;
    }

    let def = current._zod.def;
    switch (def.type) {
        case "object": {
            if(in_progress.has(current)){ return; }
            in_progress.add(current);
            for(let [key, value] of Object.entries((def as z.core.$ZodObjectDef).shape)){
                let field_path = path.length > 0 ? `${path}.${key}` : key;
                let access = get_client_access_types(value);

                if(ancestor_access.length > 0){
                    for(let access_type of ['immutable', 'readonly']){
                        if(access.includes(access_type) && !ancestor_access.some(ancestor => ancestor.includes(access_type))){
                            warnings.push(`"${field_path}" is ${access_type}, but it's inside a field that isn't ${access_type}. Updating the outer field replaces it entirely, which will erase "${field_path}". Consider making the outer field ${access_type} instead.`);
                        }
                    }
                }
                if(access.includes('readonly') && !(value as z.ZodType).safeParse(undefined).success){
                    warnings.push(`"${field_path}" is readonly but isn't optional. Readonly fields are removed from POST requests, so creating a document will fail unless the server sets "${field_path}" itself. Consider adding .optional() or .default().`);
                }

                walk_for_warnings(value, field_path, [...ancestor_access, access], in_progress, warnings);
            }
            in_progress.delete(current);
            break;
        }
        case "array":
            walk_for_warnings((def as z.core.$ZodArrayDef).element, `${path}[]`, ancestor_access, in_progress, warnings);
            break;
        case "record":
            walk_for_warnings((def as z.core.$ZodRecordDef).valueType, `${path}{}`, ancestor_access, in_progress, warnings);
            break;
        case "union":
            for(let option of (def as z.core.$ZodUnionDef).options){
                walk_for_warnings(option, path, ancestor_access, in_progress, warnings);
            }
            break;
        case "lazy":
            walk_for_warnings((def as z.core.$ZodLazyDef).getter(), path, ancestor_access, in_progress, warnings);
            break;
        default:
            break;
    }
}

function transform(zod_definition: z.core.$ZodType, client_access_types: Set<string>, memo: Map<z.core.$ZodType, z.core.$ZodType>): z.core.$ZodType {
    if(memo.has(zod_definition)){ return memo.get(zod_definition); }

    let def = zod_definition._zod.def;
    let result: z.core.$ZodType;
    switch (def.type) {
        case "object": {
            let object_def = def as z.core.$ZodObjectDef;
            let original_shape = object_def.shape;
            let new_shape = {} as z.core.$ZodShape;
            for(let [key, value] of Object.entries(original_shape)){
                if(get_client_access_types(value).some(client_access => client_access_types.has(client_access))){ continue; }
                // children are transformed lazily (and cached in memo) so that recursive schemas, which
                // reference themselves through getters in their shape, don't recurse forever.
                let transformed: z.core.$ZodType | undefined;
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
            let array_def = def as z.core.$ZodArrayDef;
            result = clone(zod_definition, { ...array_def, element: transform(array_def.element, client_access_types, memo) });
            break;
        }
        case "record": {
            let record_def = def as z.core.$ZodRecordDef;
            result = clone(zod_definition, { ...record_def, valueType: transform(record_def.valueType, client_access_types, memo) });
            break;
        }
        case "union": {
            let union_def = def as z.core.$ZodUnionDef;
            result = clone(zod_definition, { ...union_def, options: union_def.options.map(option => transform(option, client_access_types, memo)) });
            break;
        }
        case "lazy": {
            let lazy_def = def as z.core.$ZodLazyDef;
            result = clone(zod_definition, { ...lazy_def, getter: () => transform(lazy_def.getter(), client_access_types, memo) });
            break;
        }
        default: {
            if(wrapper_types.includes(def.type)){
                let wrapper_def = def as z.core.$ZodOptionalDef;
                result = clone(zod_definition, { ...wrapper_def, innerType: transform(wrapper_def.innerType, client_access_types, memo) });
            } else {
                // leaf validator: nothing to omit beneath it
                result = zod_definition;
            }
            break;
        }
    }

    memo.set(zod_definition, result);
    return result;
}

// clones a validator with a new def, keeping it linked to the original so its metadata is inherited
function clone<Def extends z.core.$ZodTypeDef>(zod_definition: z.core.$ZodType, def: Def): z.core.$ZodType {
    return z.core.clone(zod_definition, def, { parent: true });
}
