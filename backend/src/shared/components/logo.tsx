import { Html } from '@elysiajs/html';

export function ChatifyLogoMark({ class: className = 'w-10 h-10' }: { class?: string }) {
    return (
        <img
            src="/favicon.svg"
            alt="Chatify"
            width="40"
            height="40"
            class={`${className} rounded-xl shadow-lg shadow-primary/25 select-none`}
        />
    );
}
