// ! ================================================================================================================================================
// !                                             COLA DE TAREAS PARA CHAT (CONCURRENCIA LIMITADA)
// ! ================================================================================================================================================
// Objetivo:
// - Evitar que llamadas lentas (SoulChat/BD) generen backlog infinito y tumben el proceso Node.
// - Mantener el orden por chat (secuencial por `chatIdWeb`).
// - Limitar la concurrencia global (backpressure).
//
// NOTA: Cola en memoria (best-effort). Si el proceso reinicia, las tareas pendientes se pierden,
// pero el mensaje del usuario ya quedó persistido en BD (cuando BD está disponible).

const logger = require('../logger');

const MAX_CONCURRENCY = parseInt(process.env.ARBOL_TASK_CONCURRENCY || '20');
const MAX_QUEUE_SIZE = parseInt(process.env.ARBOL_TASK_MAX_QUEUE_SIZE || '5000');

let running = 0;
const globalQueue = [];
const chatChains = new Map(); // chatIdWeb -> Promise (cadena secuencial)

const runNext = () => {
    while (running < MAX_CONCURRENCY && globalQueue.length > 0) {
        const item = globalQueue.shift();
        running++;
        Promise.resolve()
            .then(item.fn)
            .then(item.resolve, item.reject)
            .finally(() => {
                running--;
                runNext();
            });
    }
};

const runWithGlobalConcurrency = (fn) => {
    return new Promise((resolve, reject) => {
        if (globalQueue.length >= MAX_QUEUE_SIZE) {
            const err = new Error('Cola de procesamiento saturada');
            err.code = 'CHAT_TASK_QUEUE_FULL';
            err.statusCode = 503;
            reject(err);
            return;
        }
        globalQueue.push({ fn, resolve, reject });
        runNext();
    });
};

/**
 * Encola una tarea asegurando orden por chat y concurrencia global.
 * @param {string} chatIdWeb
 * @param {Function} taskFn async () => void
 */
const enqueue = (chatIdWeb, taskFn) => {
    const prev = chatChains.get(chatIdWeb) || Promise.resolve();

    const chained = prev
        .catch(() => {
            // Mantener la cadena viva aunque la tarea previa falló
        })
        .then(() => runWithGlobalConcurrency(taskFn))
        .finally(() => {
            // Limpieza: si esta es la última promesa registrada, borrar la cadena
            if (chatChains.get(chatIdWeb) === chained) {
                chatChains.delete(chatIdWeb);
            }
        });

    chatChains.set(chatIdWeb, chained);

    // Logging defensivo para diagnosticar backlog
    if (globalQueue.length > Math.floor(MAX_QUEUE_SIZE * 0.8)) {
        logger.warn({
            contexto: 'queue',
            recurso: 'chatTaskQueue',
            chatIdWeb,
            running,
            queued: globalQueue.length,
            maxConcurrency: MAX_CONCURRENCY,
            maxQueueSize: MAX_QUEUE_SIZE
        }, 'Cola de tareas cerca del límite (80%)');
    }

    return chained;
};

module.exports = {
    enqueue
};

