import { z } from 'zod';

export const opstinaGevgelijaPostSchema = z.object({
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

export const opstinaGevgelijaResponseSchema = z.array(
    opstinaGevgelijaPostSchema,
);

export type OpstinaGevgelijaPost = z.infer<typeof opstinaGevgelijaPostSchema>;
