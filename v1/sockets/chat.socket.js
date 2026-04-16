// ! ================================================================================================================================================
// !                                                      MANEJO DE SOCKET.IO - CHAT
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (2025)
// @lastModified Ramón Dario Rozo Torres (2025)
// @version 1.0.0
// v1/sockets/chat.socket.js

const logger = require('../logger');
const { getOrigenSocket, getDestinoSocket, getContextoRecursoSocket } = require('../logger/context');
const mensajeController = require('../controllers/widget/mensaje.controller.js');
const chatController = require('../controllers/widget/chat.controller.js');
const mensajeModel = require('../models/widget/mensaje.model.js');
const chatModel = require('../models/widget/chat.model.js');
const dataEstatica = require('../seeds/dataEstatica.js');
const socketEmitter = require('../utils/socketEmitter');

// Almacenar información de conexiones activas
const activeConnections = new Map(); // socketId -> { chatId, userId, connectedAt }

/**
 * Configurar todos los manejadores de eventos Socket.IO
 * @param {SocketIO.Server} io - Instancia de Socket.IO Server
 */
const setupSocketHandlers = (io) => {
    // Configurar límites de conexiones para evitar saturación
    io.engine.maxHttpBufferSize = 1e6; // 1MB
    
    io.on('connection', (socket) => {
        // El sistema de logs ya maneja las conexiones automáticamente
        // No es necesario logging adicional aquí para evitar saturar logs

        // Almacenar información de conexión
        activeConnections.set(socket.id, {
            chatId: null,
            userId: null,
            connectedAt: new Date()
        });

        // ========================================================================
        // EVENTO: joinChat - Unirse a un chat
        // ========================================================================
        socket.on('joinChat', async (data) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'joinChat'),
                    data,
                    socketId: socket.id
                }, 'Evento joinChat recibido');

                // Validar datos
                if (!data || !data.chatId) {
                    socket.emit('error', {
                        message: 'chatId es requerido para unirse al chat',
                        code: 'INVALID_DATA'
                    });
                    return;
                }

                const { chatId } = data;

                // Validar que el chat existe
                const chat = await chatModel.filtrar(chatId);
                if (!chat || chat.length === 0) {
                    socket.emit('error', {
                        message: 'El chat no existe',
                        code: 'CHAT_NOT_FOUND'
                    });
                    return;
                }

                // Unirse a la sala del chat
                socket.join(chatId);

                // Actualizar información de conexión
                const connectionInfo = activeConnections.get(socket.id);
                if (connectionInfo) {
                    connectionInfo.chatId = chatId;
                }

                // Confirmar unión al chat
                socket.emit('joinedChat', {
                    chatId: chatId,
                    status: 'success'
                });

                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'joinChat'),
                    chatId,
                    socketId: socket.id
                }, 'Cliente unido al chat exitosamente');

            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'joinChat'),
                    errorMensaje: error.message,
                    errorStack: error.stack,
                    socketId: socket.id
                }, 'Error en joinChat');
                socket.emit('error', {
                    message: 'Error al unirse al chat',
                    code: 'JOIN_ERROR'
                });
            }
        });

        // ========================================================================
        // EVENTO: leaveChat - Salir de un chat
        // ========================================================================
        socket.on('leaveChat', (data) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'leaveChat'),
                    data,
                    socketId: socket.id
                }, 'Evento leaveChat recibido');

                if (data && data.chatId) {
                    socket.leave(data.chatId);
                    
                    // Actualizar información de conexión
                    const connectionInfo = activeConnections.get(socket.id);
                    if (connectionInfo) {
                        connectionInfo.chatId = null;
                    }

                    socket.emit('leftChat', {
                        chatId: data.chatId,
                        status: 'success'
                    });
                }
            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'leaveChat'),
                    errorMensaje: error.message,
                    errorStack: error.stack
                }, 'Error en leaveChat');
            }
        });

        // ========================================================================
        // EVENTO: sendMessage - Enviar mensaje
        // ========================================================================
        socket.on('sendMessage', async (data, ack) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'sendMessage'),
                    data,
                    socketId: socket.id
                }, 'Evento sendMessage recibido');

                // Validar datos
                if (!data || !data.chatId || !data.contenido) {
                    const errPayload = {
                        message: 'chatId y contenido son requeridos',
                        code: 'INVALID_DATA'
                    };
                    socket.emit('error', errPayload);
                    if (typeof ack === 'function') ack({ status: 400, ...errPayload });
                    return;
                }

                const { chatId, contenido, clientMessageId } = data;

                // Crear mock request/response para usar el controlador existente
                const mockReq = {
                    body: {
                        idChatWeb: chatId,
                        mensaje: contenido,
                        clientMessageId: clientMessageId || null
                    },
                    headers: { origin: 'socket' }
                };

                let responseData = null;
                const mockRes = {
                    json: (data) => {
                        responseData = data;
                    },
                    status: (code) => ({
                        json: (data) => {
                            responseData = { status: code, ...data };
                        }
                    })
                };

                // Llamar al controlador existente
                await mensajeController.crear(mockReq, mockRes);

                // Si exitoso, el mensaje ya fue emitido por el controlador o arbolChatBot
                // Solo confirmamos al cliente
                if (responseData && responseData.status === 200) {
                    const okPayload = {
                        chatId: chatId,
                        status: 'success',
                        message: 'Mensaje enviado correctamente',
                        messageId: responseData.messageId || null,
                        clientMessageId: clientMessageId || null
                    };
                    socket.emit('messageSent', okPayload);
                    if (typeof ack === 'function') ack({ ...okPayload, status: 200 });
                } else {
                    const status = responseData?.status || 500;
                    const errPayload = {
                        chatId: chatId,
                        message: responseData?.message || 'No se pudo crear el mensaje',
                        code: 'MESSAGE_ERROR',
                        status: status,
                        retryAfter: responseData?.retryAfter,
                        clientMessageId: clientMessageId || null
                    };
                    socket.emit('error', errPayload);
                    if (typeof ack === 'function') ack({ status, ...errPayload });
                }

            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'sendMessage'),
                    errorMensaje: error.message,
                    errorStack: error.stack,
                    socketId: socket.id
                }, 'Error en sendMessage');
                const errPayload = {
                    message: 'Error al enviar mensaje',
                    code: 'SEND_ERROR'
                };
                socket.emit('error', errPayload);
                if (typeof ack === 'function') ack({ status: 500, ...errPayload });
            }
        });

        // ========================================================================
        // EVENTO: readMessage - Marcar mensaje como leído
        // ========================================================================
        socket.on('readMessage', async (data) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'readMessage'),
                    data,
                    socketId: socket.id
                }, 'Evento readMessage recibido');

                if (!data || !data.messageId) {
                    socket.emit('error', {
                        message: 'messageId es requerido',
                        code: 'INVALID_DATA'
                    });
                    return;
                }

                const { messageId, chatId } = data;

                // Crear mock request/response
                const mockReq = {
                    body: { idMensaje: messageId },
                    headers: { origin: 'socket' }
                };

                let responseData = null;
                const mockRes = {
                    json: (data) => {
                        responseData = data;
                    },
                    status: (code) => ({
                        json: (data) => {
                            responseData = { status: code, ...data };
                        }
                    })
                };

                // Llamar al controlador
                await mensajeController.leer(mockReq, mockRes);

                if (responseData && responseData.status === 200) {
                    // Emitir confirmación a todos en el chat
                    if (chatId) {
                        socketEmitter.emitMessageRead(chatId, messageId);
                    }
                    socket.emit('messageRead', {
                        messageId: messageId,
                        status: 'success'
                    });
                } else {
                    socket.emit('error', {
                        message: 'No se pudo marcar el mensaje como leído',
                        code: 'READ_ERROR'
                    });
                }

            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'readMessage'),
                    errorMensaje: error.message,
                    errorStack: error.stack
                }, 'Error en readMessage');
                socket.emit('error', {
                    message: 'Error al marcar mensaje como leído',
                    code: 'READ_ERROR'
                });
            }
        });

        // ========================================================================
        // EVENTO: getChatHistory - Obtener historial del chat
        // ========================================================================
        socket.on('getChatHistory', async (data) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'getChatHistory'),
                    data,
                    socketId: socket.id
                }, 'Evento getChatHistory recibido');

                if (!data || !data.chatId) {
                    socket.emit('error', {
                        message: 'chatId es requerido',
                        code: 'INVALID_DATA'
                    });
                    return;
                }

                const { chatId, limit = 15, offset = 0 } = data;

                // Obtener historial con paginación
                const result = await mensajeModel.listarConversacion(chatId, limit, offset);

                // Enviar historial al cliente con metadata de paginación
                socket.emit('chatHistory', {
                    chatId: chatId,
                    messages: result?.messages || [],
                    total: result?.total || 0,
                    hasMore: result?.hasMore || false,
                    limit: result?.limit || limit,
                    offset: result?.offset || offset,
                    pagination: {
                        total: result?.total || 0,
                        limit: result?.limit || limit,
                        offset: result?.offset || offset,
                        hasMore: result?.hasMore || false,
                        currentPage: result ? Math.floor(result.offset / result.limit) + 1 : 1,
                        totalPages: result ? Math.ceil(result.total / result.limit) : 0
                    }
                });

            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'getChatHistory'),
                    errorMensaje: error.message,
                    errorStack: error.stack
                }, 'Error en getChatHistory');
                socket.emit('error', {
                    message: 'Error al obtener historial del chat',
                    code: 'HISTORY_ERROR'
                });
            }
        });

        // ========================================================================
        // EVENTO: getChatStatus - Obtener estado del chat
        // ========================================================================
        socket.on('getChatStatus', async (data) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'getChatStatus'),
                    data,
                    socketId: socket.id
                }, 'Evento getChatStatus recibido');

                if (!data || !data.chatId) {
                    socket.emit('error', {
                        message: 'chatId es requerido',
                        code: 'INVALID_DATA'
                    });
                    return;
                }

                const { chatId } = data;

                // Obtener estado del chat
                const chat = await chatModel.filtrar(chatId);

                if (chat && chat.length > 0) {
                    socket.emit('chatStatus', {
                        chatId: chatId,
                        status: chat[0].ESTADO || 'Desconocido',
                        gestion: chat[0].GESTION || 'Desconocido',
                        arbol: chat[0].ARBOL || 'Desconocido',
                        data: chat[0]
                    });
                } else {
                    socket.emit('error', {
                        message: 'Chat no encontrado',
                        code: 'CHAT_NOT_FOUND'
                    });
                }

            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'getChatStatus'),
                    errorMensaje: error.message,
                    errorStack: error.stack
                }, 'Error en getChatStatus');
                socket.emit('error', {
                    message: 'Error al obtener estado del chat',
                    code: 'STATUS_ERROR'
                });
            }
        });

        // ========================================================================
        // EVENTO: closeChat - Cerrar chat
        // ========================================================================
        socket.on('closeChat', async (data) => {
            try {
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'closeChat'),
                    data,
                    socketId: socket.id
                }, 'Evento closeChat recibido');

                if (!data || !data.chatId) {
                    socket.emit('error', {
                        message: 'chatId es requerido',
                        code: 'INVALID_DATA'
                    });
                    return;
                }

                const { chatId } = data;

                // Crear mock request/response
                const mockReq = {
                    body: { idChatWeb: chatId },
                    headers: { origin: 'socket' }
                };

                let responseData = null;
                const mockRes = {
                    json: (data) => {
                        responseData = data;
                    },
                    status: (code) => ({
                        json: (data) => {
                            responseData = { status: code, ...data };
                        }
                    })
                };

                // Llamar al controlador
                await chatController.cerrar(mockReq, mockRes);

                if (responseData && responseData.status === 200) {
                    // El controlador ya emite el evento chatClosed
                    socket.emit('chatClosed', {
                        chatId: chatId,
                        status: 'success'
                    });
                } else {
                    socket.emit('error', {
                        message: 'No se pudo cerrar el chat',
                        code: 'CLOSE_ERROR'
                    });
                }

            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'closeChat'),
                    errorMensaje: error.message,
                    errorStack: error.stack
                }, 'Error en closeChat');
                socket.emit('error', {
                    message: 'Error al cerrar el chat',
                    code: 'CLOSE_ERROR'
                });
            }
        });

        // ========================================================================
        // EVENTO: disconnect - Desconexión
        // ========================================================================
        socket.on('disconnect', () => {
            try {
                const connectionInfo = activeConnections.get(socket.id);
                
                logger.info({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'disconnect'),
                    socketId: socket.id,
                    chatId: connectionInfo?.chatId
                }, 'Desconexión Socket.IO');

                // Limpiar información de conexión
                activeConnections.delete(socket.id);
            } catch (error) {
                logger.error({
                    contexto: 'socket',
                    origen: getOrigenSocket(socket),
                    destino: getDestinoSocket(socket),
                    contextoRecurso: getContextoRecursoSocket(socket, 'disconnect'),
                    errorMensaje: error.message,
                    errorStack: error.stack
                }, 'Error en disconnect');
            }
        });

        // ========================================================================
        // EVENTO: ping - Heartbeat para mantener conexión
        // ========================================================================
        socket.on('ping', () => {
            socket.emit('pong', { timestamp: Date.now() });
        });
    });

    logger.info({ contexto: 'socket', recurso: 'setup' }, 'Manejadores de Socket.IO configurados correctamente');
};

module.exports = {
    setupSocketHandlers
};

