/**
 * Limits of documents (attachments of messages, files on the page of a bazaar). The server
 * checks them too: backend/src/modules/documents.rs.
 */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;
export const MAX_EVENT_DOCUMENTS = 10;
export const MAX_DOCUMENT_TITLE = 80;
