import { mongoose_schema_from_zod, schema_from_zod } from "./utils/mongoose_schema_from_zod.js";
import mongoose from "mongoose";
import { query_validator_from_zod } from "./utils/query_validator_from_zod.js";
import { array_children_from_zod } from "./utils/array_children_from_zod.js";
import { complex_query_validator_from_zod } from "./utils/complex_query_validator_from_zod.js";
import { find_client_access_warnings, omit_fields_by_client_access } from "./utils/omit_fields_by_client_access.js";
export class F_Collection {
    collection_id;
    collection_name_plural;
    validator;
    mongoose_schema;
    mongoose_model;
    query_validator_server;
    query_validator_client;
    advanced_query_validator_server;
    advanced_query_validator_client;
    put_validator;
    post_validator;
    is_compiled;
    array_children_map;
    array_children_post_map;
    array_children_put_map;
    access_layers;
    create_hooks;
    update_hooks;
    delete_hooks;
    post_create_hooks;
    post_update_hooks;
    post_delete_hooks;
    array_item_create_hooks;
    array_item_update_hooks;
    array_item_delete_hooks;
    array_item_post_create_hooks;
    array_item_post_update_hooks;
    array_item_post_delete_hooks;
    constructor(collection_name, collection_name_plural, validator, database = mongoose) {
        this.collection_id = collection_name;
        this.collection_name_plural = collection_name_plural;
        this.validator = validator;
        this.mongoose_schema = schema_from_zod(validator);
        this.mongoose_model = mongoose_schema_from_zod(collection_name, validator, database);
        this.query_validator_server = query_validator_from_zod(validator, 'server');
        this.query_validator_client = query_validator_from_zod(validator, 'client');
        this.advanced_query_validator_server = complex_query_validator_from_zod(validator, 'server').optional();
        this.advanced_query_validator_client = complex_query_validator_from_zod(validator, 'client').optional();
        if (!Object.hasOwn(this.validator._zod.def.shape, '_id')) {
            throw new Error(`_id is a required field, because each collection is a mongoDB object.`);
        }
        if (this.validator._zod.def.shape._id.meta()?.framework_override_type !== 'mongodb_id') {
            throw new Error(`_id must be a mongoDB ID. Use the z_mongodb_id special field.`);
        }
        for (let warning of find_client_access_warnings(validator)) {
            console.warn(`Warning in collection ${collection_name}: ${warning}`);
        }
        this.array_children_map = array_children_from_zod(validator);
        let put_base = omit_fields_by_client_access(validator, ['readonly', 'immutable']);
        let post_base = omit_fields_by_client_access(validator, ['readonly']);
        this.put_validator = put_base.partial();
        this.post_validator = Object.hasOwn(post_base._zod.def.shape, '_id') ? post_base.partial({ _id: true }) : post_base;
        this.array_children_post_map = new Map();
        this.array_children_put_map = new Map();
        Array.from(this.array_children_map.entries()).forEach((keyval) => {
            let [key, value] = keyval;
            this.array_children_post_map.set(key, omit_fields_by_client_access(value, ['readonly']).partial({ _id: true }));
            this.array_children_put_map.set(key, omit_fields_by_client_access(value, ['readonly', 'immutable']));
        });
        this.access_layers = [];
        this.is_compiled = false;
        this.create_hooks = [];
        this.update_hooks = [];
        this.delete_hooks = [];
        this.post_create_hooks = [];
        this.post_update_hooks = [];
        this.post_delete_hooks = [];
        this.array_item_create_hooks = new Map();
        this.array_item_update_hooks = new Map();
        this.array_item_delete_hooks = new Map();
        this.array_item_post_create_hooks = new Map();
        this.array_item_post_update_hooks = new Map();
        this.array_item_post_delete_hooks = new Map();
    }
    add_layers(layers, security_models) {
        if (this.is_compiled) {
            throw new Error(`Manipulating a model post-compilation doesn't work.`);
        }
        this.access_layers.push({
            layers: layers,
            security_models: security_models
        });
    }
    on_create(hook) {
        this.create_hooks.push(hook);
    }
    on_update(hook) {
        this.update_hooks.push(hook);
    }
    on_delete(hook) {
        this.delete_hooks.push(hook);
    }
    after_create(hook) {
        this.post_create_hooks.push(hook);
    }
    after_update(hook) {
        this.post_update_hooks.push(hook);
    }
    after_delete(hook) {
        this.post_delete_hooks.push(hook);
    }
    array_on_create(key, hook) {
        if (!this.array_item_create_hooks.has(key)) {
            this.array_item_create_hooks.set(key, []);
        }
        this.array_item_create_hooks.get(key).push(hook);
    }
    array_on_update(key, hook) {
        if (!this.array_item_update_hooks.has(key)) {
            this.array_item_update_hooks.set(key, []);
        }
        this.array_item_update_hooks.get(key).push(hook);
    }
    array_on_delete(key, hook) {
        if (!this.array_item_delete_hooks.has(key)) {
            this.array_item_delete_hooks.set(key, []);
        }
        this.array_item_delete_hooks.get(key).push(hook);
    }
    array_post_create(key, hook) {
        if (!this.array_item_post_create_hooks.has(key)) {
            this.array_item_post_create_hooks.set(key, []);
        }
        this.array_item_post_create_hooks.get(key).push(hook);
    }
    array_post_update(key, hook) {
        if (!this.array_item_post_update_hooks.has(key)) {
            this.array_item_post_update_hooks.set(key, []);
        }
        this.array_item_post_update_hooks.get(key).push(hook);
    }
    array_post_delete(key, hook) {
        if (!this.array_item_post_delete_hooks.has(key)) {
            this.array_item_post_delete_hooks.set(key, []);
        }
        this.array_item_post_delete_hooks.get(key).push(hook);
    }
    async perform_create_and_side_effects(data, session) {
        let created_document_data;
        if (this.create_hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                let [created_document] = await this.mongoose_model.create([data], { session: session, lean: true });
                created_document_data = created_document;
                for (let hook of this.create_hooks) {
                    await hook(session, created_document);
                }
            }, session);
        }
        else {
            created_document_data = await this.mongoose_model.create(data);
        }
        for (let hook of this.post_create_hooks) {
            try {
                await hook(created_document_data);
            }
            catch (err) {
                console.error(`Error in ${this.collection_id} after_create:`);
                console.error(err);
            }
        }
        return created_document_data;
    }
    async perform_update_and_side_effects(find, data, session) {
        let update_document_data;
        if (this.update_hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                let updated_document = await this.mongoose_model.findOneAndUpdate(find, data, { returnDocument: 'after', session: session, lean: true });
                if (!updated_document) {
                    return;
                }
                update_document_data = updated_document;
                if (update_document_data) {
                    for (let hook of this.update_hooks) {
                        await hook(session, updated_document);
                    }
                }
            }, session);
        }
        else {
            update_document_data = await this.mongoose_model.findOneAndUpdate(find, data, { returnDocument: 'after', lean: true });
        }
        if (update_document_data) {
            for (let hook of this.post_update_hooks) {
                try {
                    await hook(update_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} after_update:`);
                    console.error(err);
                }
            }
        }
        return update_document_data;
    }
    async perform_upsert_and_side_effects(find, data, session) {
        let upserted_document_data;
        let was_created = false;
        if (this.create_hooks.length > 0 || this.update_hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                let result = await this.mongoose_model.findOneAndUpdate(find, data, { returnDocument: 'after', upsert: true, includeResultMetadata: true, runValidators: true, session: session, lean: true });
                if (!result.value) {
                    return;
                }
                upserted_document_data = result.value;
                was_created = !result.lastErrorObject?.updatedExisting;
                for (let hook of (was_created ? this.create_hooks : this.update_hooks)) {
                    await hook(session, upserted_document_data);
                }
            }, session);
        }
        else {
            let result = await this.mongoose_model.findOneAndUpdate(find, data, { returnDocument: 'after', upsert: true, includeResultMetadata: true, runValidators: true, lean: true });
            upserted_document_data = result.value;
            was_created = !result.lastErrorObject?.updatedExisting;
        }
        if (upserted_document_data) {
            for (let hook of (was_created ? this.post_create_hooks : this.post_update_hooks)) {
                try {
                    await hook(upserted_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} ${was_created ? 'after_create' : 'after_update'}:`);
                    console.error(err);
                }
            }
        }
        return upserted_document_data;
    }
    async perform_delete_and_side_effects(find, session) {
        let deleted_document_data;
        if (this.delete_hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                let deleted_document = await this.mongoose_model.findOneAndDelete(find, { returnDocument: 'after', session: session, lean: true });
                deleted_document_data = deleted_document;
                if (deleted_document_data) {
                    for (let hook of this.delete_hooks) {
                        await hook(session, deleted_document);
                    }
                }
            }, session);
        }
        else {
            deleted_document_data = await this.mongoose_model.findOneAndDelete(find, { returnDocument: 'after', lean: true });
        }
        if (deleted_document_data) {
            for (let hook of this.post_delete_hooks) {
                try {
                    await hook(deleted_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} after_delete:`);
                    console.error(err);
                }
            }
        }
        return deleted_document_data;
    }
    async array_perform_create_and_side_effects(array_key, find, data, additional_updates = {}, session) {
        let update = {
            ...additional_updates,
            $push: { [array_key]: data },
        };
        let hooks = this.array_item_create_hooks.get(array_key) ?? [];
        let post_hooks = this.array_item_post_create_hooks.get(array_key) ?? [];
        let run_operation = async (session) => {
            let updated_document = await this.mongoose_model.findOneAndUpdate(find, update, { returnDocument: 'after', session: session, lean: true });
            if (!updated_document) {
                return { updated_document: updated_document, array_item: undefined };
            }
            let array = array_at_path(updated_document, array_key);
            return { updated_document: updated_document, array_item: array?.[array.length - 1] };
        };
        let updated_document_data;
        let array_item;
        if (this.update_hooks.length > 0 || hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                updated_document_data = undefined;
                array_item = undefined;
                let result = await run_operation(session);
                if (!result.updated_document) {
                    return;
                }
                updated_document_data = result.updated_document;
                array_item = result.array_item;
                for (let hook of this.update_hooks) {
                    await hook(session, updated_document_data);
                }
                for (let hook of hooks) {
                    await hook(session, array_item, updated_document_data);
                }
            }, session);
        }
        else {
            let result = await run_operation();
            updated_document_data = result.updated_document;
            array_item = result.array_item;
        }
        if (updated_document_data) {
            for (let hook of this.post_update_hooks) {
                try {
                    await hook(updated_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} after_update:`);
                    console.error(err);
                }
            }
            for (let hook of post_hooks) {
                try {
                    await hook(array_item, updated_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} array_post_create (${array_key}):`);
                    console.error(err);
                }
            }
        }
        return updated_document_data;
    }
    async array_perform_update_and_side_effects(array_key, find, item_id, data, additional_updates = {}, session) {
        let update = {
            ...additional_updates,
            $set: { [`${array_key}.$`]: { ...data, _id: item_id } },
        };
        let hooks = this.array_item_update_hooks.get(array_key) ?? [];
        let post_hooks = this.array_item_post_update_hooks.get(array_key) ?? [];
        find = { ...find, [`${array_key}._id`]: item_id };
        let run_operation = async (session) => {
            let updated_document = await this.mongoose_model.findOneAndUpdate(find, update, { returnDocument: 'after', session: session, lean: true });
            if (!updated_document) {
                return { updated_document: updated_document, array_item: undefined };
            }
            let array_item = array_at_path(updated_document, array_key)?.find((element) => String(element?._id) === String(item_id));
            return { updated_document: updated_document, array_item: array_item };
        };
        let updated_document_data;
        let array_item;
        if (this.update_hooks.length > 0 || hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                updated_document_data = undefined;
                array_item = undefined;
                let result = await run_operation(session);
                if (!result.updated_document) {
                    return;
                }
                updated_document_data = result.updated_document;
                array_item = result.array_item;
                for (let hook of this.update_hooks) {
                    await hook(session, updated_document_data);
                }
                for (let hook of hooks) {
                    await hook(session, array_item, updated_document_data);
                }
            }, session);
        }
        else {
            let result = await run_operation();
            updated_document_data = result.updated_document;
            array_item = result.array_item;
        }
        if (updated_document_data) {
            for (let hook of this.post_update_hooks) {
                try {
                    await hook(updated_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} after_update:`);
                    console.error(err);
                }
            }
            for (let hook of post_hooks) {
                try {
                    await hook(array_item, updated_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} array_post_update (${array_key}):`);
                    console.error(err);
                }
            }
        }
        return updated_document_data;
    }
    async array_perform_delete_and_side_effects(array_key, find, item_id, additional_updates = {}, session) {
        let update = {
            ...additional_updates,
            $pull: { [array_key]: { _id: item_id } },
        };
        let hooks = this.array_item_delete_hooks.get(array_key) ?? [];
        let post_hooks = this.array_item_post_delete_hooks.get(array_key) ?? [];
        find = { ...find, [`${array_key}._id`]: item_id };
        let updated_document_data;
        if (this.update_hooks.length > 0 || hooks.length > 0 || session) {
            await create_or_use_session(async (session) => {
                updated_document_data = undefined;
                let updated_document = await this.mongoose_model.findOneAndUpdate(find, update, { returnDocument: 'after', session: session, lean: true });
                if (!updated_document) {
                    return;
                }
                updated_document_data = updated_document;
                for (let hook of this.update_hooks) {
                    await hook(session, updated_document);
                }
                for (let hook of hooks) {
                    await hook(session, item_id, updated_document);
                }
            }, session);
        }
        else {
            updated_document_data = await this.mongoose_model.findOneAndUpdate(find, update, { returnDocument: 'after', lean: true });
        }
        if (updated_document_data) {
            for (let hook of this.post_update_hooks) {
                try {
                    await hook(updated_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} after_update:`);
                    console.error(err);
                }
            }
            for (let hook of post_hooks) {
                try {
                    await hook(item_id, updated_document_data);
                }
                catch (err) {
                    console.error(`Error in ${this.collection_id} array_post_delete (${array_key}):`);
                    console.error(err);
                }
            }
        }
        return updated_document_data;
    }
}
function array_at_path(document, array_key) {
    let array = array_key.split('.').reduce((current, key) => current?.[key], document);
    return Array.isArray(array) ? array : undefined;
}
async function create_or_use_session(callback, session) {
    if (session) {
        return await callback(session);
    }
    else {
        return await mongoose.connection.transaction(callback);
    }
}
//# sourceMappingURL=F_Collection.js.map