/** Arkprts errors. */

export class BaseArkprtsError extends Error {
    static defaultMessage = 'Arkprts error.';

    constructor(message?: string) {
        super(message ?? (new.target as typeof BaseArkprtsError).defaultMessage);
        this.name = new.target.name;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}

export class NotLoggedInError extends BaseArkprtsError {
    static override defaultMessage = 'Not logged in.';
}

export class ArkPrtsError extends BaseArkprtsError {
    static override defaultMessage = 'Arkprts error.';

    data: Record<string, unknown>;

    constructor(data: Record<string, unknown>) {
        const message = (new.target as typeof ArkPrtsError).defaultMessage;
        super(`[${data?.result}] ${message} ${JSON.stringify(data)}`);
        this.data = data;
    }
}

export class GameServerError extends ArkPrtsError {
    statusCode: number;
    error: string;
    code: number;
    msg: string;
    info: Record<string, unknown>;

    constructor(data: Record<string, unknown>) {
        super(data);
        this.statusCode = typeof data.statusCode === 'number' ? data.statusCode : 400;
        this.error = String(data.error);
        this.code = typeof data.code === 'number' ? data.code : 0;
        this.msg = typeof data.msg === 'string' ? data.msg : '';
        this.info = typeof data.info === 'string' ? (JSON.parse(data.info) as Record<string, unknown>) : {};
        // override the message built by ArkPrtsError to mirror the python behavior
        this.message = JSON.stringify(data);
    }
}

export class GeetestError extends ArkPrtsError {
    static override defaultMessage = 'Geetest verification is required.';

    challenge: string;
    gt: string;

    constructor(data: Record<string, unknown>) {
        super(data);
        const captcha = data.captcha as Record<string, unknown>;
        this.challenge = String(captcha.challenge);
        this.gt = String(captcha.gt);
    }
}

export class InvalidStatusError extends ArkPrtsError {
    status: number;

    constructor(status: number, data: Record<string, unknown>) {
        super(data);
        this.status = status;
        this.message = `[${status}] ${JSON.stringify(data)}`;
    }
}

export class InvalidContentTypeError extends BaseArkprtsError {
    static override defaultMessage = 'Invalid content type.';

    content: string;

    constructor(content: string) {
        super();
        this.content = content;
    }
}
