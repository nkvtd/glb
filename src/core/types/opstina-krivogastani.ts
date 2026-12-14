import type { ReportInsert } from '../schema.js';

export type OpstinaKrivogastaniPayload = {
    postId: number;
    date: string;
    dateGmt: string;
    link: string;
    title: string;
};

export type OpstinaKrivogastaniReportInsert = Omit<
    ReportInsert,
    'rawPayload'
> & {
    rawPayload: OpstinaKrivogastaniPayload;
};
