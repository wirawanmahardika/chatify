export class ChatServiceError extends Error {
    readonly status: number;

    constructor(message: string, status: number = 403) {
        super(message);
        this.name = 'ChatServiceError';
        this.status = status;
    }
}
