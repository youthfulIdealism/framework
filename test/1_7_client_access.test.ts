import assert from "assert";

import { z_mongodb_id, z_readonly, z_immutable } from '../dist/utils/mongoose_schema_from_zod.js';
import { F_Collection } from '../dist/F_Collection.js';
import { F_Collection_Registry } from '../dist/F_Collection_Registry.js'
import { F_SM_Open_Access } from '../dist/F_Security_Models/F_SM_Open_Access.js'
import { z } from 'zod'

import got from 'got'
import express, { Express } from 'express'
import mongoose, { Mongoose } from "mongoose";
import { Server } from "http";

/*
 * Checks that the API endpoints really ignore readonly and immutable fields sent by the client.
 */
describe('Client access through the API', function () {
    const port = 4601;
    let express_app: Express;
    let server: Server;
    let db_connection: Mongoose;

    const validate_doc = z.object({
        _id: z_mongodb_id,
        title: z.string(),
        approved: z_readonly(z.boolean()).optional(),
        owner_id: z_immutable(z_mongodb_id),
        notes: z.array(z.object({
            _id: z_mongodb_id.optional(),
            text: z.string(),
            author: z_immutable(z.string()).optional(),
            flagged: z_readonly(z.boolean()).optional(),
        })).optional(),
    });

    let collection_doc: F_Collection<'doc', typeof validate_doc>;
    let registry: F_Collection_Registry;

    const owner_id = String(new mongoose.Types.ObjectId());
    const other_owner_id = String(new mongoose.Types.ObjectId());

    before(async function() {
        express_app = express();
        express_app.use(express.json());
        db_connection = await mongoose.connect('mongodb://127.0.0.1:27017/');

        // notes[].author and notes[].flagged deliberately trigger the nesting warnings, so silence them
        let original_warn = console.warn;
        console.warn = () => {};
        try {
            collection_doc = new F_Collection('doc', 'docs', validate_doc);
        } finally {
            console.warn = original_warn;
        }
        collection_doc.add_layers([], [new F_SM_Open_Access(collection_doc)]);

        let proto_registry = new F_Collection_Registry();
        registry = proto_registry.register(collection_doc);
        registry.compile(express_app, '/api');

        server = express_app.listen(port);

        // wait for a moment because otherwise stuff breaks for no reason
        await new Promise(resolve => setTimeout(resolve, 200))
    })

    after(async function (){
        await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
        mongoose.connection.modelNames().forEach(ele => mongoose.connection.deleteModel(ele));
        db_connection.modelNames().forEach(ele => db_connection.deleteModel(ele));

        await new Promise(resolve => setTimeout(resolve, 500))

        await db_connection.disconnect()

        await new Promise(resolve => setTimeout(resolve, 500))
    });

    beforeEach(async function(){
        for(let collection of Object.values(registry.collections)){
            //@ts-ignore
            await collection.mongoose_model.collection.drop();
        }
    })

    it(`should ignore readonly fields but accept immutable fields on POST`, async function () {
        let results: any = await got.post(`http://localhost:${port}/api/doc`, {
            json: { title: 'a', approved: true, owner_id: owner_id }
        }).json();

        assert.equal(results.data.title, 'a');
        assert.equal(results.data.owner_id, owner_id);
        assert.equal(results.data.approved, undefined);

        let stored: any = await collection_doc.mongoose_model.findById(results.data._id).lean();
        assert.equal(stored.approved, undefined);
        assert.equal(String(stored.owner_id), owner_id);
    });

    it(`should ignore readonly and immutable fields on PUT`, async function () {
        let doc = await collection_doc.mongoose_model.create({ title: 'a', approved: false, owner_id: owner_id });

        let results: any = await got.put(`http://localhost:${port}/api/doc/${doc._id}`, {
            json: { title: 'b', approved: true, owner_id: other_owner_id }
        }).json();

        assert.equal(results.data.title, 'b');
        assert.equal(results.data.approved, false);
        assert.equal(results.data.owner_id, owner_id);

        let stored: any = await collection_doc.mongoose_model.findById(doc._id).lean();
        assert.equal(stored.title, 'b');
        assert.equal(stored.approved, false);
        assert.equal(String(stored.owner_id), owner_id);
    });

    it(`should ignore readonly fields but accept immutable fields on an array child POST`, async function () {
        let doc = await collection_doc.mongoose_model.create({ title: 'a', owner_id: owner_id, notes: [] });

        let results: any = await got.post(`http://localhost:${port}/api/doc/${doc._id}/notes`, {
            json: { text: 'note', author: 'alice', flagged: true }
        }).json();

        assert.equal(results.data.notes.length, 1);
        assert.equal(results.data.notes[0].text, 'note');
        assert.equal(results.data.notes[0].author, 'alice');
        assert.equal(results.data.notes[0].flagged, undefined);
    });

    it(`should not let the client set readonly or immutable fields on an array child PUT`, async function () {
        let doc = await collection_doc.mongoose_model.create({ title: 'a', owner_id: owner_id, notes: [{ text: 'note', author: 'alice', flagged: false }] });
        let note_id = String((doc as any).notes[0]._id);

        let results: any = await got.put(`http://localhost:${port}/api/doc/${doc._id}/notes/${note_id}`, {
            json: { _id: note_id, text: 'edited', author: 'mallory', flagged: true }
        }).json();

        let note = results.data.notes[0];
        assert.equal(note.text, 'edited');
        assert.equal(String(note._id), note_id);
        // the array child PUT replaces the whole item, so the stored values aren't kept (which is what the
        // nesting warnings are about), but the client's values must never be written.
        assert.notEqual(note.author, 'mallory');
        assert.notEqual(note.flagged, true);
    });

    it(`should reject a POST that is missing a required immutable field`, async function () {
        await assert.rejects(got.post(`http://localhost:${port}/api/doc`, {
            json: { title: 'a' }
        }).json(), (err: any) => err.response?.statusCode === 400);
    });
});
