import { z } from 'zod';

export const opstinaStrumicaPostSchema = z.object({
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

export const opstinaStrumicaResponseSchema = z.array(opstinaStrumicaPostSchema);

export type OpstinaStrumicaPost = z.infer<typeof opstinaStrumicaPostSchema>;
