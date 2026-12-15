import type { ReportInsert } from '../schema.js';

export type OpstinaGevgelijaPayload = {
    postId: number;
    date: string;
    dateGmt: string;
    link: string;
    title: string;
};

export type OpstinaGevgelijaReportInsert = Omit<ReportInsert, 'rawPayload'> & {
    rawPayload: OpstinaGevgelijaPayload;
};
