import { z } from 'zod';

export const esmHeatingPostSchema = z.object({
    id: z.number().int(),
    date: z.string(),
    date_gmt: z.string(),
    link: z.string(),
    title: z.object({
        rendered: z.string(),
    }),
    content: z.object({
        rendered: z.string(),
    }),
});

export const esmHeatingResponseSchema = z.array(esmHeatingPostSchema);

export type EsmHeatingPost = z.infer<typeof esmHeatingPostSchema>;
