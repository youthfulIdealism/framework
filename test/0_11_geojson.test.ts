import assert from "assert";
import { z } from 'zod'
import { Schema } from 'mongoose'

import { z_geojson, schema_from_zod } from '../dist/utils/mongoose_schema_from_zod.js';
import { query_validator_from_zod } from '../dist/utils/query_validator_from_zod.js';
import { complex_query_validator_from_zod } from '../dist/utils/complex_query_validator_from_zod.js';
import { query_object_to_mongodb_query, find_near_query_error } from '../dist/utils/query_object_to_mongodb_query.js';
import { type_from_zod } from '../dist/code_generation/utils/type_from_zod.js';

describe('geojson', function () {
    describe('z_geojson validator', function () {
        let valid = {
            'a point': { type: 'Point', coordinates: [-73.9, 40.7] },
            'a point with an altitude': { type: 'Point', coordinates: [-73.9, 40.7, 10] },
            'a multipoint': { type: 'MultiPoint', coordinates: [[0, 0], [1, 1]] },
            'a linestring': { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
            'a multilinestring': { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] },
            'a polygon': { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
            'a multipolygon': { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] },
            'a geometry collection': { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [1, 2] }] },
        };
        for(let [label, value] of Object.entries(valid)){
            it(`should accept ${label}`, function () {
                assert.ok(z_geojson.safeParse(value).success);
            });
        }

        let invalid = {
            'a string': 'hello',
            'null': null,
            'an unknown geometry type': { type: 'Circle', coordinates: [1, 2] },
            'a point with an out-of-range latitude': { type: 'Point', coordinates: [0, 91] },
            'a point with an out-of-range longitude': { type: 'Point', coordinates: [181, 0] },
            'a linestring with one position': { type: 'LineString', coordinates: [[0, 0]] },
            'a polygon whose ring is not closed': { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] },
            'a polygon whose ring is too short': { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 0]]] },
            'a nested geometry collection': { type: 'GeometryCollection', geometries: [{ type: 'GeometryCollection', geometries: [] }] },
        };
        for(let [label, value] of Object.entries(invalid)){
            it(`should reject ${label}`, function () {
                assert.ok(!z_geojson.safeParse(value).success);
            });
        }
    });

    describe('mongoose schema', function () {
        it('should store geojson as Mixed with a 2dsphere index', function () {
            let mongoose_schema = schema_from_zod(z.object({ location: z_geojson }));
            assert.deepEqual(mongoose_schema, { location: { mongoose_type: Schema.Types.Mixed, index: '2dsphere', required: true } });
        });

        it('should handle an optional geojson field', function () {
            let mongoose_schema = schema_from_zod(z.object({ location: z_geojson.optional() }));
            assert.deepEqual(mongoose_schema, { location: { mongoose_type: Schema.Types.Mixed, index: '2dsphere', required: false } });
        });
    });

    describe('simple query validator', function () {
        let validator = z.object({ location: z_geojson });

        it('should convert a server-side _near filter into a $near query', function () {
            let query_validator = query_validator_from_zod(validator, 'server');
            let parsed = query_validator.parse({
                location_near: JSON.stringify({ longitude: -73.9, latitude: 40.7, max_distance: 1000, min_distance: 10 }),
            });
            assert.deepEqual(query_object_to_mongodb_query(parsed), {
                location: {
                    $near: {
                        $geometry: { type: 'Point', coordinates: [-73.9, 40.7] },
                        $maxDistance: 1000,
                        $minDistance: 10,
                    }
                }
            });
        });

        it('should leave out distances that were not given', function () {
            let query_validator = query_validator_from_zod(validator, 'server');
            let parsed = query_validator.parse({ location_near: JSON.stringify({ longitude: 1, latitude: 2 }) });
            assert.deepEqual(query_object_to_mongodb_query(parsed), {
                location: { $near: { $geometry: { type: 'Point', coordinates: [1, 2] } } }
            });
        });

        it('should support _exists', function () {
            let query_validator = query_validator_from_zod(validator, 'server');
            let parsed = query_validator.parse({ location_exists: 'true' });
            assert.deepEqual(query_object_to_mongodb_query(parsed), { location: { $exists: true } });
        });

        let bad_near_values = {
            'non-JSON': 'not json',
            'an out-of-range latitude': JSON.stringify({ longitude: 0, latitude: 100 }),
            'a missing longitude': JSON.stringify({ latitude: 0 }),
            'a negative distance': JSON.stringify({ longitude: 0, latitude: 0, max_distance: -1 }),
            'a min_distance greater than max_distance': JSON.stringify({ longitude: 0, latitude: 0, max_distance: 1, min_distance: 2 }),
            'an unknown key': JSON.stringify({ longitude: 0, latitude: 0, radius: 2 }),
        };
        for(let [label, value] of Object.entries(bad_near_values)){
            it(`should reject a _near filter with ${label}`, function () {
                let query_validator = query_validator_from_zod(validator, 'server');
                assert.ok(!query_validator.safeParse({ location_near: value }).success);
            });
        }

        it('should not let geojson fields be sorted on', function () {
            let query_validator = query_validator_from_zod(validator, 'server');
            assert.ok(!query_validator.safeParse({ sort: 'location' }).success);
        });

        it('should accept a _near object on the client side', function () {
            let query_validator = query_validator_from_zod(validator, 'client');
            assert.ok(query_validator.safeParse({ location_near: { longitude: 1, latitude: 2, max_distance: 5 } }).success);
        });
    });

    describe('advanced query validator', function () {
        let validator = z.object({ location: z_geojson });
        let near = { $near: { $geometry: { type: 'Point', coordinates: [1, 2] }, $maxDistance: 100 } };

        it('should accept a $near query', function () {
            let advanced_validator = complex_query_validator_from_zod(validator, 'server');
            assert.deepEqual(advanced_validator.parse({ $and: [{ location: near }] }), { $and: [{ location: near }] });
        });

        it('should reject a $near query whose $geometry is not a point', function () {
            let advanced_validator = complex_query_validator_from_zod(validator, 'server');
            assert.ok(!advanced_validator.safeParse({ $and: [{ location: { $near: { $geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] } } } }] }).success);
        });
    });

    describe('find_near_query_error', function () {
        let near = { $near: { $geometry: { type: 'Point', coordinates: [1, 2] } } };

        it('should allow a single $near, including inside an $and', function () {
            assert.equal(find_near_query_error({ location: near }), undefined);
            assert.equal(find_near_query_error({ $and: [{ name: 'a' }, { $and: [{ location: near }] }] }), undefined);
        });

        it('should reject more than one $near', function () {
            assert.notEqual(find_near_query_error({ $and: [{ location: near }, { $and: [{ location: near }] }] }), undefined);
        });

        it('should reject a $near inside an $or', function () {
            assert.notEqual(find_near_query_error({ $and: [{ name: 'a' }, { $or: [{ $and: [{ location: near }] }] }] }), undefined);
        });
    });

    describe('client library types', function () {
        it('should generate a typescript type for a geojson field', function () {
            let type = type_from_zod(z.object({ location: z_geojson })).join('\n');
            assert.ok(type.includes(`"location": ({ "type": "Point", "coordinates": [number, number, number?] }`));
            assert.ok(type.includes(`"type": "GeometryCollection"`));
        });

        it('should generate a _near type for the client query', function () {
            let type = type_from_zod(query_validator_from_zod(z.object({ location: z_geojson }), 'client'))
                .join('\n').replace(/\s/g, '');
            assert.ok(type.includes(`"location_near"?:{"longitude":number"latitude":number"max_distance"?:number"min_distance"?:number}`), type);
            assert.ok(type.includes(`"location_exists"?:boolean`), type);
        });
    });
});
