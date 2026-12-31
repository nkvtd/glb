import { z } from 'zod';

export const opstinaDelcevoPostSchema = z.object({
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

export const opstinaDelcevoResponseSchema = z.array(opstinaDelcevoPostSchema);

export type OpstinaDelcevoPost = z.infer<typeof opstinaDelcevoPostSchema>;
