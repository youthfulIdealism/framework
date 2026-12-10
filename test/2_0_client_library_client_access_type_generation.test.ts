import assert from "assert";
import { rimraf } from 'rimraf'

import { z_mongodb_id, z_readonly, z_immutable } from '../dist/utils/mongoose_schema_from_zod.js';
import { F_Collection } from '../dist/F_Collection.js';
import { F_Collection_Registry } from '../dist/F_Collection_Registry.js'
import { F_SM_Open_Access } from '../dist/F_Security_Models/F_SM_Open_Access.js'
import { z } from 'zod'
import { generate_client_library } from '../dist/code_generation/generate_client_library.js'

import mongoose from "mongoose";
import { mkdir, readFile } from "fs/promises";

const remove_whitespace = (input: string): string => input.replaceAll(/[\n\r\s]+/g, '')

// builds a collection (with its construction-time warnings silenced) and generates the client library for it
async function generate(validator: z.ZodObject) {
    let original_warn = console.warn;
    console.warn = () => {};
    let test_collection;
    try {
        test_collection = new F_Collection('test_collection', 'test_collections', validator);
    } finally {
        console.warn = original_warn;
    }
    test_collection.add_layers([], [new F_SM_Open_Access(test_collection)]);

    let registry = new F_Collection_Registry().register(test_collection);
    await generate_client_library('./test/tmp', registry);
}

async function read_type(file: string) {
    return remove_whitespace(await readFile(`./test/tmp/src/types/${file}.ts`, { encoding: 'utf-8' }));
}

// array child types are written into the collection's file rather than into types/
async function read_array_child_type(type_name: string) {
    let collection_file = await readFile('./test/tmp/src/Test_Collection.ts', { encoding: 'utf-8' });
    let match = collection_file.match(new RegExp(`export type ${type_name} = \\{[^]*?\\n\\}`));
    assert.ok(match, `could not find ${type_name} in the generated collection file`);
    return remove_whitespace(match[0]);
}

describe('Client Library Generation: z_readonly and z_immutable', function () {

    before(async function() {
        // wait for a moment because otherwise stuff breaks for no reason
        await new Promise(resolve => setTimeout(resolve, 200))
    })

    beforeEach(async function(){
        this.timeout(20000);
        mongoose.connection.modelNames().forEach(ele => mongoose.connection.deleteModel(ele));

        await rimraf('./test/tmp');
        await mkdir('./test/tmp');
    })

    it(`should keep readonly and immutable fields in the main type`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            title: z.string(),
            created_at: z_readonly(z.date()).optional(),
            owner_id: z_immutable(z_mongodb_id),
        }));

        assert.equal(await read_type('test_collection'), remove_whitespace(`export type test_collection = {
            "_id": string
            "title": string
            "created_at"?: Date
            "owner_id": string
        }`));
    });

    it(`should omit readonly fields, but not immutable fields, from the POST type`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            title: z.string(),
            created_at: z_readonly(z.date()).optional(),
            owner_id: z_immutable(z_mongodb_id),
        }));

        assert.equal(await read_type('test_collection_post'), remove_whitespace(`export type test_collection_post = {
            "_id"?: string
            "title": string
            "owner_id": string
        }`));
    });

    it(`should omit readonly and immutable fields from the PUT type`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            title: z.string(),
            created_at: z_readonly(z.date()).optional(),
            owner_id: z_immutable(z_mongodb_id),
        }));

        assert.equal(await read_type('test_collection_put'), remove_whitespace(`export type test_collection_put = {
            "_id"?: string
            "title"?: string
        }`));
    });

    it(`should omit fields whether the marker is inside or outside of .optional() and .nullable()`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            title: z.string(),
            ro_outside: z_readonly(z.string()).optional(),
            ro_inside: z_readonly(z.string().optional()),
            im_outside: z_immutable(z.number()).nullable(),
            im_inside: z_immutable(z.number().nullable()),
        }));

        assert.equal(await read_type('test_collection_post'), remove_whitespace(`export type test_collection_post = {
            "_id"?: string
            "title": string
            "im_outside": number | null
            "im_inside": number | null
        }`));
        assert.equal(await read_type('test_collection_put'), remove_whitespace(`export type test_collection_put = {
            "_id"?: string
            "title"?: string
        }`));
    });

    it(`should omit a whole readonly or immutable object, including its contents`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            locked: z_readonly(z.object({ a: z.string(), inner: z_readonly(z.string()).optional() })).optional(),
            frozen: z_immutable(z.object({ b: z.string(), inner: z_immutable(z.string()) })),
        }));

        assert.equal(await read_type('test_collection_post'), remove_whitespace(`export type test_collection_post = {
            "_id"?: string
            "frozen": {
                "b": string
                "inner": string
            }
        }`));
        assert.equal(await read_type('test_collection_put'), remove_whitespace(`export type test_collection_put = {
            "_id"?: string
        }`));
    });

    it(`should omit nested fields inside objects, arrays, records and unions`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            nested: z.object({
                a: z.string(),
                ro: z_readonly(z.string()).optional(),
                im: z_immutable(z.number()),
            }),
            list: z.array(z.object({
                x: z.number(),
                ro: z_readonly(z.number()).optional(),
                im: z_immutable(z.number()),
            })),
            rec: z.record(z.string(), z.object({
                y: z.number(),
                ro: z_readonly(z.number()).optional(),
                im: z_immutable(z.number()),
            })),
            un: z.object({
                k: z.enum(['a']),
                ro: z_readonly(z.string()).optional(),
                im: z_immutable(z.string()),
            }).or(z.object({
                k: z.enum(['b']),
                q: z.string(),
            })),
        }));

        assert.equal(await read_type('test_collection_post'), remove_whitespace(`export type test_collection_post = {
            "_id"?: string
            "nested": {
                "a": string
                "im": number
            }
            "list": ({
                "x": number
                "im": number
            })[]
            "rec": {
                [key: string]: {
                    "y": number
                    "im": number
                }
            }
            "un": {
                "k": ("a")
                "im": string
            } | {
                "k": ("b")
                "q": string
            }
        }`));
        assert.equal(await read_type('test_collection_put'), remove_whitespace(`export type test_collection_put = {
            "_id"?: string
            "nested"?: {
                "a": string
            }
            "list"?: ({
                "x": number
            })[]
            "rec"?: {
                [key: string]: {
                    "y": number
                }
            }
            "un"?: {
                "k": ("a")
            } | {
                "k": ("b")
                "q": string
            }
        }`));
    });

    it(`should omit readonly and immutable fields from the array child POST and PUT types`, async function () {
        await generate(z.object({
            _id: z_mongodb_id,
            notes: z.array(z.object({
                _id: z_mongodb_id,
                text: z.string(),
                author_id: z_immutable(z_mongodb_id),
                edited_at: z_readonly(z.date()).optional(),
            })),
        }));

        assert.equal(await read_array_child_type('test_collection_notes_post'), remove_whitespace(`export type test_collection_notes_post = {
            "_id"?: string
            "text": string
            "author_id": string
        }`));
        assert.equal(await read_array_child_type('test_collection_notes_put'), remove_whitespace(`export type test_collection_notes_put = {
            "_id": string
            "text": string
        }`));
    });

    it(`should omit fields inside recursive schemas`, async function () {
        type Tree_Node = { label: string, secret?: string, children: Tree_Node[] };
        const validate_tree_node: z.ZodType<Tree_Node> = z.object({
            label: z.string(),
            secret: z_readonly(z.string()).optional(),
            get children() { return z.array(validate_tree_node); },
        });

        await generate(z.object({
            _id: z_mongodb_id,
            tree: validate_tree_node,
        }));

        let post_type = await read_type('test_collection_post');
        let put_type = await read_type('test_collection_put');
        let main_type = await read_type('test_collection');
        assert.ok(main_type.includes('"secret"?:string'), main_type);
        assert.ok(!post_type.includes('secret'), post_type);
        assert.ok(!put_type.includes('secret'), put_type);
        assert.ok(post_type.includes('"label":string') && post_type.includes('"children"'), post_type);
    });
});
