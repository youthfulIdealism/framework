import assert from "assert";
import mongoose from "mongoose";

import { z_mongodb_id, z_readonly, z_immutable } from '../dist/utils/mongoose_schema_from_zod.js';
import { omit_fields_by_client_access, get_client_access_types, find_client_access_warnings } from '../dist/utils/omit_fields_by_client_access.js';
import { F_Collection } from '../dist/F_Collection.js';
import { z } from 'zod'

const id = '0123456789abcdef01234567';

// runs fn with console.warn captured, returning everything that was warned
function capture_warnings(fn: () => void): string[] {
    let warnings: string[] = [];
    let original_warn = console.warn;
    console.warn = (...args: any[]) => { warnings.push(args.join(' ')); };
    try { fn(); } finally { console.warn = original_warn; }
    return warnings;
}

describe('Client access: z_readonly and z_immutable', function () {
    it('should record the client access in the metadata without losing existing metadata', function () {
        assert.equal(z_readonly(z.string()).meta()?.framework_client_access, 'readonly');
        assert.equal(z_immutable(z.string()).meta()?.framework_client_access, 'immutable');

        let immutable_id = z_immutable(z_mongodb_id);
        assert.equal(immutable_id.meta()?.framework_client_access, 'immutable');
        assert.equal(immutable_id.meta()?.framework_override_type, 'mongodb_id');
    });

    it('should find the client access on any layer of the wrapper chain', function () {
        assert.deepEqual(get_client_access_types(z.string()), []);
        assert.deepEqual(get_client_access_types(z_readonly(z.string())), ['readonly']);
        assert.deepEqual(get_client_access_types(z_readonly(z.string()).optional()), ['readonly']);
        assert.deepEqual(get_client_access_types(z_readonly(z.string().optional())), ['readonly']);
        assert.deepEqual(get_client_access_types(z_immutable(z.string()).nullable().default(null)), ['immutable']);
    });

    it('should still build a mongoose ObjectId for an immutable or readonly mongoDB ID', function () {
        let collection = new F_Collection('client_access_ids', 'client_access_idss', z.object({
            _id: z_mongodb_id,
            owner_id: z_immutable(z_mongodb_id),
            created_by: z_readonly(z_mongodb_id).optional(),
        }));
        assert.equal(collection.mongoose_schema.owner_id.mongoose_type, mongoose.Schema.Types.ObjectId);
        assert.equal(collection.mongoose_schema.created_by.mongoose_type, mongoose.Schema.Types.ObjectId);
    });
});

describe('Client access: omit_fields_by_client_access', function () {
    it('should omit top-level fields, wherever the marker is in the wrapper chain', function () {
        let validator = z.object({
            a: z.string(),
            outer: z_readonly(z.string()).optional(),
            inner: z_readonly(z.string().optional()),
            im: z_immutable(z.number()),
        });

        let readonly_omitted = omit_fields_by_client_access(validator, ['readonly']);
        assert.deepEqual(Object.keys(readonly_omitted.shape).sort(), ['a', 'im']);
        assert.deepEqual(readonly_omitted.parse({ a: 'a', outer: 'o', inner: 'i', im: 1 }), { a: 'a', im: 1 });

        let both_omitted = omit_fields_by_client_access(validator, ['readonly', 'immutable']);
        assert.deepEqual(both_omitted.parse({ a: 'a', outer: 'o', inner: 'i', im: 1 }), { a: 'a' });
    });

    it('should omit fields in nested objects, array elements, record values and union options', function () {
        let validator = z.object({
            nested: z.object({ a: z.string(), ro: z_readonly(z.string()) }).optional(),
            items: z.array(z.object({ x: z.number(), ro: z_readonly(z.number()) })),
            rec: z.record(z.string(), z.object({ y: z.number(), ro: z_readonly(z.number()) })),
            un: z.object({ k: z.enum(['a']), ro: z_readonly(z.string()) }).or(z.object({ k: z.enum(['b']), q: z.string() })),
        });

        let omitted = omit_fields_by_client_access(validator, ['readonly']);
        assert.deepEqual(omitted.parse({
            nested: { a: 'a', ro: 'r' },
            items: [{ x: 1, ro: 2 }],
            rec: { key: { y: 1, ro: 2 } },
            un: { k: 'a', ro: 'r' },
        }), {
            nested: { a: 'a' },
            items: [{ x: 1 }],
            rec: { key: { y: 1 } },
            un: { k: 'a' },
        });
        // the stripped fields are no longer required, either
        assert.ok(omitted.safeParse({ nested: { a: 'a' }, items: [{ x: 1 }], rec: { key: { y: 1 } }, un: { k: 'a' } }).success);
    });

    it('should omit fields in recursive schemas', function () {
        type Tree_Node = { label: string, secret?: string, children: Tree_Node[] };
        const validate_tree_node: z.ZodType<Tree_Node> = z.object({
            label: z.string(),
            secret: z_readonly(z.string()).optional(),
            get children() { return z.array(validate_tree_node); },
        });

        let omitted = omit_fields_by_client_access(validate_tree_node, ['readonly']);
        assert.deepEqual(omitted.parse({
            label: 'root', secret: 's',
            children: [{ label: 'child', secret: 's', children: [{ label: 'grandchild', secret: 's', children: [] }] }],
        }), {
            label: 'root',
            children: [{ label: 'child', children: [{ label: 'grandchild', children: [] }] }],
        });
    });

    it('should leave the original validator untouched', function () {
        let validator = z.object({ a: z.string(), ro: z_readonly(z.string()), nested: z.object({ ro: z_readonly(z.string()) }) });
        omit_fields_by_client_access(validator, ['readonly']);
        assert.deepEqual(validator.parse({ a: 'a', ro: 'r', nested: { ro: 'r' } }), { a: 'a', ro: 'r', nested: { ro: 'r' } });
    });

    it('should keep the metadata of the fields it keeps', function () {
        let validator = z.object({ _id: z_mongodb_id, owner_id: z_immutable(z_mongodb_id), ro: z_readonly(z.string()) });
        let omitted = omit_fields_by_client_access(validator, ['readonly']);
        assert.equal((omitted.shape._id as any).meta()?.framework_override_type, 'mongodb_id');
        assert.equal((omitted.shape.owner_id as any).meta()?.framework_client_access, 'immutable');
    });
});

describe('Client access: F_Collection validators', function () {
    const validate_doc = z.object({
        _id: z_mongodb_id,
        title: z.string(),
        created_at: z_readonly(z.date()).optional(),
        owner_id: z_immutable(z_mongodb_id),
        locked: z_readonly(z.object({ a: z.string() })).optional(),
        frozen: z_immutable(z.object({ b: z.string() })),
        notes: z.array(z.object({
            _id: z_mongodb_id,
            text: z.string(),
            author_id: z_immutable(z_mongodb_id),
            edited_at: z_readonly(z.date()).optional(),
        })),
    });
    const full_document = {
        _id: id, title: 't', created_at: new Date(), owner_id: id,
        locked: { a: 'a' }, frozen: { b: 'b' },
        notes: [{ _id: id, text: 'n', author_id: id, edited_at: new Date() }],
    };
    let collection: F_Collection<'client_access_doc', typeof validate_doc>;

    before(function () {
        capture_warnings(() => {
            collection = new F_Collection('client_access_doc', 'client_access_docs', validate_doc);
        });
    });

    it('should omit readonly fields from the post_validator', function () {
        assert.deepEqual(collection.post_validator.parse(full_document), {
            _id: id, title: 't', owner_id: id, frozen: { b: 'b' },
            notes: [{ _id: id, text: 'n', author_id: id }],
        });
    });

    it('should omit readonly and immutable fields from the put_validator', function () {
        assert.deepEqual(collection.put_validator.parse(full_document), {
            _id: id, title: 't',
            notes: [{ _id: id, text: 'n' }],
        });
    });

    it('should omit readonly fields from the array child POST validator', function () {
        assert.deepEqual(collection.array_children_post_map.get('notes').parse({ text: 'n', author_id: id, edited_at: new Date() }), {
            text: 'n', author_id: id,
        });
    });

    it('should omit readonly and immutable fields from the array child PUT validator', function () {
        assert.deepEqual(collection.array_children_put_map.get('notes').parse({ _id: id, text: 'n', author_id: id, edited_at: new Date() }), {
            _id: id, text: 'n',
        });
    });

    it('should keep every field in the main validator and the unstripped array child validator', function () {
        assert.deepEqual(Object.keys(collection.validator.parse(full_document)).sort(), Object.keys(full_document).sort());
        assert.deepEqual(Object.keys(collection.array_children_map.get('notes').parse(full_document.notes[0])).sort(), ['_id', 'author_id', 'edited_at', 'text']);
    });
});

describe('Client access: warnings', function () {
    it('should not warn about correct usage', function () {
        assert.deepEqual(find_client_access_warnings(z.object({
            _id: z_mongodb_id,
            created_at: z_readonly(z.date()).optional(),
            stamp: z_readonly(z.number().default(0)),
            owner_id: z_immutable(z_mongodb_id),
            locked: z_readonly(z.object({ inner: z_readonly(z.string()).optional(), plain: z.string() })).optional(),
            frozen: z_immutable(z.object({ inner: z_immutable(z.string()), plain: z.string() })),
            deep: z_immutable(z.object({ mid: z.object({ inner: z_immutable(z.string()) }) })),
            plain: z.object({ a: z.string(), list: z.array(z.object({ b: z.string() })) }),
        })), []);
    });

    it('should warn about a readonly field that is not optional', function () {
        let warnings = find_client_access_warnings(z.object({ created_by: z_readonly(z_mongodb_id) }));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /"created_by" is readonly but isn't optional/);
    });

    it('should warn about a readonly field that is only nullable, since mongoose still requires it', function () {
        let warnings = find_client_access_warnings(z.object({ maybe: z_readonly(z.string().nullable()) }));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /"maybe" is readonly but isn't optional/);
    });

    it('should warn about a readonly field inside a field that is not readonly', function () {
        let warnings = find_client_access_warnings(z.object({
            nested: z.object({ ro: z_readonly(z.string()).optional() }),
            frozen: z_immutable(z.object({ ro: z_readonly(z.string()).optional() })),
        }));
        assert.equal(warnings.length, 2);
        assert.match(warnings[0], /"nested.ro" is readonly, but it's inside a field that isn't readonly/);
        assert.match(warnings[1], /"frozen.ro" is readonly, but it's inside a field that isn't readonly/);
    });

    it('should warn about an immutable field inside a field that is not immutable', function () {
        let warnings = find_client_access_warnings(z.object({ nested: z.object({ im: z_immutable(z.string()) }) }));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /"nested.im" is immutable, but it's inside a field that isn't immutable/);
    });

    it('should report the path through arrays, records and unions', function () {
        let warnings = find_client_access_warnings(z.object({
            items: z.array(z.object({ im: z_immutable(z.string()) })),
            rec: z.record(z.string(), z.object({ im: z_immutable(z.string()) })),
            un: z.object({ k: z.enum(['a']), im: z_immutable(z.string()) }).or(z.object({ k: z.enum(['b']) })),
        }));
        assert.deepEqual(warnings.map(warning => warning.match(/^"([^"]+)"/)[1]), ['items[].im', 'rec{}.im', 'un.im']);
    });

    it('should report both problems for a nested readonly field that is not optional', function () {
        let warnings = find_client_access_warnings(z.object({ nested: z.object({ ro: z_readonly(z.string()) }) }));
        assert.equal(warnings.length, 2);
    });

    it('should handle recursive schemas, warning once per field', function () {
        type Tree_Node = { label: string, note?: string, children: Tree_Node[] };
        const validate_tree_node: z.ZodType<Tree_Node> = z.object({
            label: z.string(),
            note: z_readonly(z.string()).optional(),
            get children() { return z.array(validate_tree_node); },
        });
        let warnings = find_client_access_warnings(z.object({ tree: validate_tree_node.optional() }));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /"tree.note" is readonly/);
    });

    it('should print the warnings with the collection name when a collection is created', function () {
        let warnings = capture_warnings(() => new F_Collection('client_access_warn', 'client_access_warns', z.object({
            _id: z_mongodb_id,
            created_by: z_readonly(z_mongodb_id),
        })));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /^Warning in collection client_access_warn: "created_by" is readonly but isn't optional/);
    });

    it('should not print anything for a collection without problems', function () {
        let warnings = capture_warnings(() => new F_Collection('client_access_clean', 'client_access_cleans', z.object({
            _id: z_mongodb_id,
            created_at: z_readonly(z.date()).optional(),
            owner_id: z_immutable(z_mongodb_id),
        })));
        assert.deepEqual(warnings, []);
    });
});
