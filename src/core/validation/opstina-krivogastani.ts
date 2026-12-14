import { z } from 'zod';

export const opstinaKrivogastaniPostSchema = z.object({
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

export const opstinaKrivogastaniResponseSchema = z.array(
    opstinaKrivogastaniPostSchema,
);

export type OpstinaKrivogastaniPost = z.infer<
    typeof opstinaKrivogastaniPostSchema
>;
