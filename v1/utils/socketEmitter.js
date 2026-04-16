// ! ================================================================================================================================================
// !                                                      SOCKET.IO EMITTER UTILITY
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (2025)
// @lastModified Ramón Dario Rozo Torres (2025)
// @version 2.0.0
// v1/utils/socketEmitter.js

const logger = require('../logger');

let ioInstance = null;

// * SET IO INSTANCE
const setIOInstance = (io) => {
    ioInstance = io;
    logger.info({ contexto: 'socket', recurso: 'socketEmitter' }, 'Socket.IO instance configurada');
};

// * GET IO INSTANCE
const getIOInstance = () => {
    return ioInstance;
};

// ========================================================================
// EMISIONES DE MENSAJES
// ========================================================================

/**
 * Emitir nuevo mensaje a todos los clientes en un chat
 * @param {string} chatId - ID del chat
 * @param {object} messageData - Datos del mensaje
 */
const emitNewMessage = (chatId, messageData) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitNewMessage', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        // Formatear datos del mensaje según estructura esperada
        const formattedMessage = {
            ID_MENSAJE: messageData.ID_MENSAJE || messageData.msg_id || Date.now().toString(),
            FECHA: messageData.FECHA || messageData.msg_fecha || new Date().toISOString(),
            ID_CHAT: messageData.ID_CHAT || messageData.msg_fk_id_chat,
            REMITE: messageData.REMITE || messageData.msg_remitente,
            ESTADO: messageData.ESTADO || messageData.msg_estado || 'Recibido',
            TIPO: messageData.TIPO || messageData.msg_tipo || 'texto',
            CONTENIDO: messageData.CONTENIDO || messageData.msg_contenido || messageData.contenido,
            ENLACES: messageData.ENLACES || messageData.msg_enlaces || '-',
            LECTURA: messageData.LECTURA || messageData.msg_lectura || 'No Leído',
            DESCRIPCION: messageData.DESCRIPCION || messageData.msg_descripcion || '',
            REGISTRO: messageData.REGISTRO || messageData.msg_registro || 'Activo',
            ACTUALIZACION: messageData.ACTUALIZACION || messageData.msg_actualizacion || new Date().toISOString()
        };

        ioInstance.to(chatId).emit('newMessage', formattedMessage);
        
        logger.info({
            contexto: 'socket',
            recurso: 'emitNewMessage',
            chatId,
            messageId: formattedMessage.ID_MENSAJE
        }, 'Mensaje emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitNewMessage',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo nuevo mensaje');
    }
};

/**
 * Emitir mensaje desde SoulChat
 * @param {string} chatId - ID del chat
 * @param {object} messageData - Datos del mensaje
 */
const emitSoulChatMessage = (chatId, messageData) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitSoulChatMessage', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('soulChatMessage', {
            chatId: chatId,
            message: messageData,
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitSoulChatMessage',
            chatId
        }, 'Mensaje SoulChat emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitSoulChatMessage',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo mensaje SoulChat');
    }
};

/**
 * Emitir confirmación de mensaje leído
 * @param {string} chatId - ID del chat
 * @param {number} messageId - ID del mensaje
 */
const emitMessageRead = (chatId, messageId) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitMessageRead', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('messageRead', {
            chatId: chatId,
            messageId: messageId,
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitMessageRead',
            chatId,
            messageId
        }, 'Mensaje leído emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitMessageRead',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo mensaje leído');
    }
};

// ========================================================================
// EMISIONES DE CHAT
// ========================================================================

/**
 * Emitir evento cuando se crea un chat
 * @param {string} chatId - ID del chat
 * @param {object} chatData - Datos del chat
 */
const emitChatCreated = (chatId, chatData) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitChatCreated', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('chatCreated', {
            chatId: chatId,
            chatData: chatData,
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitChatCreated',
            chatId
        }, 'Chat creado emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitChatCreated',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo chat creado');
    }
};

/**
 * Emitir evento cuando se cierra un chat
 * @param {string} chatId - ID del chat
 * @param {string} reason - Razón del cierre
 * @param {string} message - Mensaje opcional
 */
const emitChatClosed = (chatId, reason, message) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitChatClosed', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('chatClosed', {
            chatId: chatId,
            reason: reason || 'Cerrado por usuario',
            message: message,
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitChatClosed',
            chatId,
            reason
        }, 'Chat cerrado emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitChatClosed',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo chat cerrado');
    }
};

/**
 * Emitir cambio de estado del chat
 * @param {string} chatId - ID del chat
 * @param {object} statusData - Datos del estado
 */
const emitChatStatusChanged = (chatId, statusData) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitChatStatusChanged', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('chatStatusChanged', {
            chatId: chatId,
            status: statusData.status,
            gestion: statusData.gestion,
            arbol: statusData.arbol,
            data: statusData,
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitChatStatusChanged',
            chatId,
            status: statusData.status
        }, 'Estado de chat cambiado emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitChatStatusChanged',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo cambio de estado de chat');
    }
};

// ========================================================================
// EMISIONES DE ARCHIVOS
// ========================================================================

/**
 * Emitir evento cuando se suben archivos adjuntos
 * @param {string} chatId - ID del chat
 * @param {object} fileData - Datos del archivo
 * @param {number} messageId - ID del mensaje creado
 */
const emitFileUploaded = (chatId, fileData, messageId) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitFileUploaded', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('fileUploaded', {
            chatId: chatId,
            fileData: fileData,
            messageId: messageId,
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitFileUploaded',
            chatId,
            messageId
        }, 'Archivo subido emitido via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitFileUploaded',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo archivo subido');
    }
};

// ========================================================================
// EMISIONES DE INACTIVIDAD
// ========================================================================

/**
 * Emitir alerta de inactividad
 * @param {string} chatId - ID del chat
 * @param {number} tiempoInactividad - Tiempo de inactividad en minutos
 * @param {string} tipo - Tipo de alerta: 'alerta' o 'cierre'
 */
const emitInactivityAlert = (chatId, tiempoInactividad, tipo) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitInactivityAlert', chatId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        ioInstance.to(chatId).emit('inactivityAlert', {
            chatId: chatId,
            tiempoInactividad: tiempoInactividad,
            tipo: tipo, // 'alerta' o 'cierre'
            timestamp: new Date().toISOString()
        });

        logger.info({
            contexto: 'socket',
            recurso: 'emitInactivityAlert',
            chatId,
            tiempoInactividad,
            tipo
        }, 'Alerta de inactividad emitida via Socket.IO');
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitInactivityAlert',
            chatId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo alerta de inactividad');
    }
};

// ========================================================================
// EMISIONES DE ERRORES
// ========================================================================

/**
 * Emitir error a un socket específico
 * @param {string} socketId - ID del socket
 * @param {object} errorData - Datos del error
 */
const emitError = (socketId, errorData) => {
    if (!ioInstance) {
        logger.warn({ contexto: 'socket', recurso: 'emitError', socketId }, 'Socket.IO instance no disponible');
        return;
    }

    try {
        const socket = ioInstance.sockets.sockets.get(socketId);
        if (socket) {
            socket.emit('error', {
                message: errorData.message || 'Error desconocido',
                code: errorData.code || 'UNKNOWN_ERROR',
                timestamp: new Date().toISOString()
            });
        }
    } catch (error) {
        logger.error({
            contexto: 'socket',
            recurso: 'emitError',
            socketId,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error emitiendo error al socket');
    }
};

module.exports = {
    setIOInstance,
    getIOInstance,
    // Mensajes
    emitNewMessage,
    emitSoulChatMessage,
    emitMessageRead,
    // Chat
    emitChatCreated,
    emitChatClosed,
    emitChatStatusChanged,
    // Archivos
    emitFileUploaded,
    // Inactividad
    emitInactivityAlert,
    // Errores
    emitError
};