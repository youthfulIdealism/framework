import { z } from "zod/v4";
import mongoose from "mongoose";
import { validator_group } from './zod_loop_seperator.js';
export declare const z_mongodb_id: z.ZodCustom<string, string>;
export declare const geojson_longitude: z.ZodNumber;
export declare const geojson_latitude: z.ZodNumber;
declare const underlying_geojson_validator: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"Point">;
    coordinates: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"MultiPoint">;
    coordinates: z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"LineString">;
    coordinates: z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"MultiLineString">;
    coordinates: z.ZodArray<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"Polygon">;
    coordinates: z.ZodArray<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"MultiPolygon">;
    coordinates: z.ZodArray<z.ZodArray<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>>>;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"GeometryCollection">;
    geometries: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"Point">;
        coordinates: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"MultiPoint">;
        coordinates: z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"LineString">;
        coordinates: z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"MultiLineString">;
        coordinates: z.ZodArray<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"Polygon">;
        coordinates: z.ZodArray<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"MultiPolygon">;
        coordinates: z.ZodArray<z.ZodArray<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodOptional<z.ZodNumber>], null>>>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strip>], "type">;
export type GeoJSON_Geometry = z.infer<typeof underlying_geojson_validator>;
export declare const geojson_typescript_type: string;
export declare const z_geojson: z.ZodCustom<{
    type: "Point";
    coordinates: [number?, number?, number?, ...unknown[]];
} | {
    type: "MultiPoint";
    coordinates: [number?, number?, number?, ...unknown[]][];
} | {
    type: "LineString";
    coordinates: [number?, number?, number?, ...unknown[]][];
} | {
    type: "MultiLineString";
    coordinates: [number?, number?, number?, ...unknown[]][][];
} | {
    type: "Polygon";
    coordinates: [number?, number?, number?, ...unknown[]][][];
} | {
    type: "MultiPolygon";
    coordinates: [number?, number?, number?, ...unknown[]][][][];
} | {
    type: "GeometryCollection";
    geometries: ({
        type: "Point";
        coordinates: [number?, number?, number?, ...unknown[]];
    } | {
        type: "MultiPoint";
        coordinates: [number?, number?, number?, ...unknown[]][];
    } | {
        type: "LineString";
        coordinates: [number?, number?, number?, ...unknown[]][];
    } | {
        type: "MultiLineString";
        coordinates: [number?, number?, number?, ...unknown[]][][];
    } | {
        type: "Polygon";
        coordinates: [number?, number?, number?, ...unknown[]][][];
    } | {
        type: "MultiPolygon";
        coordinates: [number?, number?, number?, ...unknown[]][][][];
    })[];
}, {
    type: "Point";
    coordinates: [number?, number?, number?, ...unknown[]];
} | {
    type: "MultiPoint";
    coordinates: [number?, number?, number?, ...unknown[]][];
} | {
    type: "LineString";
    coordinates: [number?, number?, number?, ...unknown[]][];
} | {
    type: "MultiLineString";
    coordinates: [number?, number?, number?, ...unknown[]][][];
} | {
    type: "Polygon";
    coordinates: [number?, number?, number?, ...unknown[]][][];
} | {
    type: "MultiPolygon";
    coordinates: [number?, number?, number?, ...unknown[]][][][];
} | {
    type: "GeometryCollection";
    geometries: ({
        type: "Point";
        coordinates: [number?, number?, number?, ...unknown[]];
    } | {
        type: "MultiPoint";
        coordinates: [number?, number?, number?, ...unknown[]][];
    } | {
        type: "LineString";
        coordinates: [number?, number?, number?, ...unknown[]][];
    } | {
        type: "MultiLineString";
        coordinates: [number?, number?, number?, ...unknown[]][][];
    } | {
        type: "Polygon";
        coordinates: [number?, number?, number?, ...unknown[]][][];
    } | {
        type: "MultiPolygon";
        coordinates: [number?, number?, number?, ...unknown[]][][][];
    })[];
}>;
export declare function z_readonly<T extends z.ZodType>(validator: T): T;
export declare function z_immutable<T extends z.ZodType>(validator: T): T;
export declare function mongoose_schema_from_zod<T>(schema_name: string, zod_definition: z.core.$ZodType, database?: typeof mongoose): mongoose.Model<T, {}, {}, {}, mongoose.IfAny<T, any, mongoose.Document<unknown, {}, T, {}, mongoose.DefaultSchemaOptions> & mongoose.Require_id<T> & {
    __v: number;
} & mongoose.AddDefaultId<T, {}, mongoose.DefaultSchemaOptions>>, any, T>;
export declare function schema_from_zod(zod_definition: z.core.$ZodType): any;
export declare function schema_entry_from_zod(zod_definition: z.ZodType, loop_detector: Map<any, validator_group>): any;
export {};
