import type { ReportInsert } from '../schema.js';

export type OpstinaDelcevoPayload = {
    postId: number;
    date: string;
    dateGmt: string;
    link: string;
    title: string;
};

export type OpstinaDelcevoReportInsert = Omit<ReportInsert, 'rawPayload'> & {
    rawPayload: OpstinaDelcevoPayload;
};
