// ! ================================================================================================================================================
// !                                   WATCHDOG: ESPERA DE RESPUESTA DESDE SOULCHAT (MENSAJES EN BD)
// ! ================================================================================================================================================
// Objetivo:
// - Si el mensaje del usuario se persistió pero NO llega respuesta de SoulChat por X tiempo,
//   crear un mensaje informativo en BD (tbl_mensaje_activo) y actualizar cht_descripcion.
// - Evitar caer en inactividad (usar tipo de mensaje excluido: "Error API").
//
// Nota: Esto NO “fuerza” una respuesta de SoulChat; solo mejora UX y trazabilidad.

const logger = require('../logger');
const mensajeModel = require('../models/widget/mensaje.model');
const chatModel = require('../models/widget/chat.model');
const dataEstatica = require('../seeds/dataEstatica');

const WAIT_NOTICE_MS = parseInt(process.env.SOULCHAT_WAIT_NOTICE_MS || '60000'); // 60s
// chatIdWeb -> { t1 }
const timers = new Map();

const clearTimers = (chatIdWeb) => {
    const existing = timers.get(chatIdWeb);
    if (existing) {
        if (existing.t1) clearTimeout(existing.t1);
        timers.delete(chatIdWeb);
    }
};

const WAIT_DESCRIP_PREFIX = 'Esperando respuesta de SoulChat';

const createWaitMessage = async (idChat, chatIdWeb, seconds) => {
    const estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
    const tipoMensaje = dataEstatica.configuracion.tipoMensaje.errorApi; // EXCLUIDO de inactividad (backend ya lo excluye)
    const enlaces = '-';
    const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
    const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
    const responsable = dataEstatica.configuracion.responsable;

    const descripcion = `${WAIT_DESCRIP_PREFIX} (${seconds}s)`;
    const contenido = dataEstatica.mensajes.esperaSoulChat;

    // Persistir mensaje y actualizar descripción del chat (para monitor/trazabilidad)
    await mensajeModel.crear(
        idChat,
        chatIdWeb,
        estadoMensaje,
        tipoMensaje,
        contenido,
        enlaces,
        lectura,
        descripcion,
        estadoRegistro,
        responsable
    );

    // Actualizar descripción del chat (trazabilidad)
    try { await chatModel.error(`SoulChat no ha respondido o se está demorando (${seconds}s).`, idChat); } catch (e) { }
};

/**
 * Programar watchdog de espera para un chat.
 * Se re-programa por chat (último mensaje del usuario).
 */
const schedule = (chatIdWeb, idChat) => {
    if (!chatIdWeb || !idChat) return;

    // Resetear timers por chat (solo nos interesa el último mensaje del usuario)
    clearTimers(chatIdWeb);

    const t1 = setTimeout(async () => {
        try {
            // Si ya hay respuesta del bot, no hacer nada.
            const ultimo = await mensajeModel.filtrarUltimoMensaje(chatIdWeb);
            if (ultimo && (ultimo.ESTADO || '').toLowerCase() === 'enviado') return;

            // Evitar duplicados: si el último mensaje ya es nuestro aviso, no volver a crearlo.
            const tipoUltimo = (ultimo?.TIPO || '').toString().toLowerCase();
            const descUltimo = (ultimo?.DESCRIPCION || '').toString();
            if (tipoUltimo === 'error api' && descUltimo.startsWith(WAIT_DESCRIP_PREFIX)) return;

            await createWaitMessage(idChat, chatIdWeb, Math.round(WAIT_NOTICE_MS / 1000));
        } catch (error) {
            logger.warn({
                contexto: 'watchdog',
                recurso: 'pendingSoulChatResponse.notice1',
                chatIdWeb,
                idChat,
                errorMensaje: error.message
            }, 'No se pudo crear mensaje de espera (60s)');
        }
    }, WAIT_NOTICE_MS);
    t1.unref?.();

    timers.set(chatIdWeb, { t1 });
};

/**
 * Marcar el chat como “respondido” y limpiar timers.
 */
const resolve = (chatIdWeb) => {
    clearTimers(chatIdWeb);
};

module.exports = {
    schedule,
    resolve
};

