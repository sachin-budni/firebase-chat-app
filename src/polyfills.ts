import { Buffer } from 'buffer';
import * as processModule from 'process';
import * as EventEmitter from 'events';
import * as stream from 'stream-browserify';

(window as any).global = window;
(window as any).Buffer = Buffer;
(window as any).EventEmitter = EventEmitter;
(window as any).stream = stream;

// Create an extensible process object
if (!(window as any).process || !('nextTick' in (window as any).process)) {
    const processPolyfill = {
        ...processModule,
        nextTick: (fn: any, ...args: any[]) => setTimeout(() => fn(...args), 0),
        env: { ...(processModule.env || {}) },
        stdout: { write: () => { } },
        stderr: { write: () => { } },
        version: 'v16.0.0',
        versions: { node: '16.0.0' },
        platform: 'browser',
        browser: true
    };
    (window as any).process = processPolyfill;
}

// Polyfill for inherits (used by readable-stream inside simple-peer)
(window as any).inherits = function (ctor: any, superCtor: any) {
    if (superCtor) {
        ctor.super_ = superCtor;
        ctor.prototype = Object.create(superCtor.prototype, {
            constructor: {
                value: ctor,
                enumerable: false,
                writable: true,
                configurable: true
            }
        });
    }
};
