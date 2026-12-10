import { z } from "zod/v4";
import mongoose from "mongoose";
import { validator_group } from './zod_loop_seperator.js';
export declare const z_mongodb_id: z.ZodCustom<string, string>;
export declare function z_readonly<T extends z.ZodType>(validator: T): T;
export declare function z_immutable<T extends z.ZodType>(validator: T): T;
export declare function mongoose_schema_from_zod<T>(schema_name: string, zod_definition: z.core.$ZodType, database?: typeof mongoose): mongoose.Model<T, {}, {}, {}, mongoose.IfAny<T, any, mongoose.Document<unknown, {}, T, {}, mongoose.DefaultSchemaOptions> & mongoose.Require_id<T> & {
    __v: number;
} & mongoose.AddDefaultId<T, {}, mongoose.DefaultSchemaOptions>>, any, T>;
export declare function schema_from_zod(zod_definition: z.core.$ZodType): any;
export declare function schema_entry_from_zod(zod_definition: z.ZodType, loop_detector: Map<any, validator_group>): any;
