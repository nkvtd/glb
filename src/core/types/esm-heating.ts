import type { ReportInsert } from '../schema.js';

export type EsmHeatingPayload = {
    postId: number;
    date: string;
    dateGmt: string;
    link: string;
    title: string;
    street: string | null;
    streets: string[];
    restoredByPostId: number | null;
};

export type EsmHeatingReportInsert = Omit<ReportInsert, 'rawPayload'> & {
    rawPayload: EsmHeatingPayload;
};
