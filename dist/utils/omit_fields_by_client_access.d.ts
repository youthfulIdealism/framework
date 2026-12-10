import { z } from "zod/v4";
export declare function omit_fields_by_client_access<T extends z.ZodType>(zod_definition: T, client_access_types: string[]): T;
export declare function get_client_access_types(zod_definition: z.core.$ZodType): string[];
export declare function find_client_access_warnings(zod_definition: z.core.$ZodType): string[];
