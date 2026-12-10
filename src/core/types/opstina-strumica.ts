import type { ReportInsert } from '../schema.js';

export type OpstinaStrumicaPayload = {
    postId: number;
    date: string;
    dateGmt: string;
    link: string;
    title: string;
};

export type OpstinaStrumicaReportInsert = Omit<ReportInsert, 'rawPayload'> & {
    rawPayload: OpstinaStrumicaPayload;
};
