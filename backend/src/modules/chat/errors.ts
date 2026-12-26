import { AppError } from '../../shared/errors';

export class ChatServiceError extends AppError {
    constructor(message: string, status = 403) {
        super(message, status);
        this.name = 'ChatServiceError';
    }
}
