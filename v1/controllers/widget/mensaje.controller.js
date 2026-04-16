// ! ================================================================================================================================================
// !                                                      CONTROLADORES PARA MENSAJE
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (24 de Enero de 2025)
// @lastModified Ramón Dario Rozo Torres (24 de Enero de 2025)
// @version 1.0.0
// v1/controllers/widget/mensaje.controller.js

// ! REQUIRES
const moment = require('moment');
const { validationResult } = require('express-validator');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, './../../.env') });
const model = require('../../models/widget/mensaje.model.js');
const dataEstatica = require('../../seeds/dataEstatica.js');
const modelChat = require('../../models/widget/chat.model.js');
const modelArbolChatBot = require('../../models/widget/arbolChatBot.model.js');
const serviceSoulChat = require('../../services/serviceSoulChat.service.js');
const logger = require('../../logger');
const { getOrigen, getDestino, getContextoRecurso } = require('../../logger/context');
const socketEmitter = require('../../utils/socketEmitter');
const chatTaskQueue = require('../../utils/chatTaskQueue');
const pendingSoulChatResponse = require('../../utils/pendingSoulChatResponse');

// ! CONTROLADORES
// * CREAR
const crear = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.crear',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            body: req.body
        }, 'Controller mensaje.controller.js → crear');
        // todo: Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.crear',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.crear');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // todo: Obtener los datos de la petición
        const {
            idChatWeb,
            mensaje
        } = req.body;

        // todo: Validar si el chat existe
        const verificarChat = await modelChat.filtrar(idChatWeb);
        if (verificarChat.length > 0) {
            // todo: Preparamos los datos por defecto
            let idChat = verificarChat[0].ID_CHAT;
            let remitente = idChatWeb;
            // OPTIMIZACIÓN: Obtener estadoGestionChat del chat ya consultado para evitar consultas redundantes
            let estadoGestionChat = verificarChat[0].GESTION || null;
            let estadoMensaje = dataEstatica.configuracion.estadoMensaje.recibido;
            let tipoMensaje = dataEstatica.configuracion.tipoMensaje.texto;
            let contenido = mensaje;
            let enlaces = '-';
            // Regla de negocio: si el mensaje es creado por el usuario (estado = Recibido),
            // debe quedar como leído inmediatamente (el usuario ya lo visualizó en su UI).
            let lectura = dataEstatica.configuracion.lecturaMensaje.leido;
            let descripcion = 'Se crea el mensaje con éxito.';
            let estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
            let responsable = dataEstatica.configuracion.responsable;

            // todo: Crear el registro - OPTIMIZACIÓN: Pasar estadoGestionChat para evitar consultas redundantes
            const result = await model.crear(idChat, remitente, estadoMensaje, tipoMensaje, contenido, enlaces, lectura, descripcion, estadoRegistro, responsable, estadoGestionChat);

            // OPTIMIZACIÓN: Responder inmediatamente y procesar arbolChatBot de forma asíncrona
            // Esto evita que la respuesta HTTP se bloquee esperando la API externa
            if (result) {
                // Responder inmediatamente al cliente
                logger.info({
                    contexto: 'controller',
                    recurso: 'mensaje.crear',
                    origen: getOrigen(req),
                    destino: getDestino(req),
                    contextoRecurso: getContextoRecurso(req),
                    codigoRespuesta: 200,
                    rta: 'El mensaje se ha creado correctamente en el sistema.',
                    idChat,
                    remitente
                }, 'Mensaje creado exitosamente');
                
                // Enviar respuesta HTTP inmediatamente
                res.json({
                    status: 200,
                    type: 'success',
                    title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                    message: 'El mensaje se ha creado correctamente en el sistema.',
                    messageId: result?.insertId || null,
                    idChat: idChat
                });

                // Si el mensaje quedó persistido, empezamos a esperar respuesta externa (SoulChat).
                // Si SoulChat no responde en 60-120s, se dejará un mensaje informativo en BD.
                try {
                    pendingSoulChatResponse.schedule(remitente, idChat);
                } catch (e) { }

                // OPTIMIZACIÓN: Procesar arbolChatBot de forma asíncrona (no bloquear respuesta HTTP)
                // Pasar datos del chat ya obtenidos para evitar consulta redundante
                // CRÍTICO: Encolar por chat + limitar concurrencia global para evitar que SoulChat/BD lenta tumbe el proceso.
                chatTaskQueue.enqueue(remitente, async () => {
                    await modelArbolChatBot.arbolChatBot(remitente, contenido, verificarChat[0]);
                }).catch(error => {
                    logger.error({
                        contexto: 'controller',
                        recurso: 'mensaje.crear.arbolChatBot.queue',
                        origen: getOrigen(req),
                        destino: getDestino(req),
                        contextoRecurso: getContextoRecurso(req),
                        errorMensaje: error.message,
                        errorStack: error.stack,
                        idChat,
                        remitente
                    }, 'Error procesando arbolChatBot en cola');
                });
                
                return;
            } else {
                // Si no se creó el mensaje (result es false), responder con error
                logger.warn({
                    contexto: 'controller',
                    recurso: 'mensaje.crear',
                    origen: getOrigen(req),
                    destino: getDestino(req),
                    contextoRecurso: getContextoRecurso(req),
                    codigoRespuesta: 500,
                    idChat,
                    remitente
                }, 'No se pudo crear el mensaje');
                return res.status(500).json({
                    status: 500,
                    type: 'error',
                    title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                    message: 'No se pudo crear el mensaje, por favor intenta de nuevo.',
                });
            }
        } else {
            // todo: Enviar respuesta
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.crear',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: 'El chat no existe en el sistema.',
                idChatWeb
            }, 'Intento de crear mensaje sin chat existente');
            res.json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'El chat no existe en el sistema.'
            });

            const url = `${process.env.URL_API_SOUL_CHAT}/v1/messenger/send-to-agent;`

            fetch(url, {
                method: 'POST',
                body: JSON.stringify({
                    "idConversation": idChat
                })
            }).catch(() => { });
        }
    } catch (error) {
        const statusCode = error.statusCode || 500;
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.crear',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: statusCode,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → crear');
        res.status(statusCode).json({
            status: statusCode,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: statusCode === 503
                ? 'Servicio temporalmente no disponible. Por favor intenta de nuevo en unos segundos.'
                : 'No se pudo crear el mensaje, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        });
    }
};

// * CREAR MENSJAJE DESDE SOUL CHAT
const crearSoulChat = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.crearSoulChat',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            body: req.body
        }, 'Controller mensaje.controller.js → crearSoulChat');
        // todo: Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.crearSoulChat',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.crearSoulChat');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // todo: Obtener los datos de la petición
        const {
            idChat,
            remitente,
            estado,
            tipo,
            contenido,
            enlaces
        } = req.body;

        // todo: Data por defecto
        const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
        const descripcion = 'Se crea el mensaje solicitado por soul chat con éxito.';
        const registro = dataEstatica.configuracion.estadoRegistro.activo;
        const responsable = dataEstatica.configuracion.responsable;

        // todo: Crear el registro
        const result = await model.crearSoulChat(idChat, remitente, estado, tipo, contenido, enlaces, lectura, descripcion, registro, responsable);

        // todo: Enviar respuesta
        if (result) {
            // Ya llegó respuesta desde SoulChat: cancelar watchdog de espera.
            try {
                pendingSoulChatResponse.resolve(remitente);
            } catch (e) { }

            // Emitir mensaje desde SoulChat via Socket.IO
            try {
                socketEmitter.emitSoulChatMessage(remitente, {
                    ID_MENSAJE: result.insertId || Date.now().toString(),
                    ID_CHAT: idChat,
                    REMITE: remitente,
                    ESTADO: estado,
                    TIPO: tipo,
                    CONTENIDO: contenido,
                    ENLACES: enlaces,
                    // Por regla de negocio, los mensajes mostrados en el widget quedan como leídos.
                    LECTURA: dataEstatica.configuracion.lecturaMensaje.leido,
                    DESCRIPCION: descripcion,
                    FECHA: new Date().toISOString()
                });
            } catch (emitError) {
                logger.warn({
                    contexto: 'controller',
                    recurso: 'mensaje.crearSoulChat',
                    errorMensaje: emitError.message
                }, 'Error emitiendo soulChatMessage via Socket.IO');
            }

            // todo: Enviar respuesta
            logger.info({
                contexto: 'controller',
                recurso: 'mensaje.crearSoulChat',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 200,
                rta: 'El mensaje se ha creado correctamente en el sistema.',
                idChat,
                remitente
            }, 'Mensaje Soul Chat creado exitosamente');
            return res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'El mensaje se ha creado correctamente en el sistema.',
            });
        }
    } catch (error) {
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.crearSoulChat',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → crearSoulChat');
        res.status(500).json({
            status: 500,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: 'No se pudo crear el mensaje, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        });
    }
};

// * LISTAR NO LEÍDOS
const listarNoLeido = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.listarNoLeido',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            query: req.query
        }, 'Controller mensaje.controller.js → listarNoLeido');
        // todo: Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.listarNoLeido',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.listarNoLeido');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // todo: Obtener los datos de la petición
        const {
            idChatWeb
        } = req.query;

        // todo: Valores por defecto
        let lectura = dataEstatica.configuracion.lecturaMensaje.leido;

        // todo: Listar los mensajes
        const result = await model.listarNoLeido(idChatWeb, lectura);

        if (result) {
            // todo: Enviar respuesta
            logger.info({
                contexto: 'controller',
                recurso: 'mensaje.listarNoLeido',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 200,
                rta: 'Los mensajes se han listado correctamente en el sistema.',
                totalMensajes: result.length,
                idChatWeb
            }, 'Mensajes no leídos listados exitosamente');
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'Los mensajes se han listado correctamente en el sistema.',
                data: result
            });
        }
    } catch (error) {
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.listarNoLeido',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → listarNoLeido');
        res.status(500).json({
            status: 500,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: 'No se pudo listar los mensajes, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        });
    }
};

// * LEER
const leer = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.leer',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            body: req.body
        }, 'Controller mensaje.controller.js → leer');
        // todo: Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.leer',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.leer');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // todo: Obtener los datos de la petición
        const {
            idMensaje
        } = req.body;

        // todo: Valores por defecto
        let lectura = dataEstatica.configuracion.lecturaMensaje.leido;

        // todo: Leer el mensaje
        const result = await model.leer(idMensaje, lectura);

        // Verificar si se actualizó correctamente (result es un array con [resultado] o result directamente)
        const affectedRows = Array.isArray(result) && result[0] ? result[0].affectedRows : (result && result.affectedRows ? result.affectedRows : 0);
        
        if (result && affectedRows > 0) {
            // todo: Enviar respuesta
            logger.info({
                contexto: 'controller',
                recurso: 'mensaje.leer',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 200,
                rta: 'El mensaje se ha leído correctamente en el sistema.',
                idMensaje,
                affectedRows
            }, 'Mensaje leído exitosamente');
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'El mensaje se ha leído correctamente en el sistema.',
            });
        } else {
            // Si no se actualizó ningún registro, aún así responder con éxito (puede estar ya leído)
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.leer',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                idMensaje,
                affectedRows
            }, 'Mensaje ya estaba leído o no se encontró');
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'El mensaje se ha leído correctamente en el sistema.',
            });
        }
    } catch (error) {
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.leer',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → leer');
        res.status(500).json({
            status: 500,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: 'No se pudo leer el mensaje, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        });
    }
};

// * ADJUNTAR ARCHIVOS
const adjuntarArchivos = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.adjuntarArchivos',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            body: req.body
        }, 'Controller mensaje.controller.js → adjuntarArchivos');
        // Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.adjuntarArchivos',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.adjuntarArchivos');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // Obtener los datos de la petición
        const { idChatWeb, mensaje } = req.body;
        const archivos = req.files;

        if (!archivos || archivos.length === 0) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.adjuntarArchivos',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: 'No se han recibido archivos.'
            }, 'Adjuntar archivos - sin archivos recibidos');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'No se han recibido archivos.'
            });
        }

        // Validar extensiones de archivos
        const allowedExtensions = ['pdf', 'xls', 'xlsx', 'jpg', 'png', 'doc', 'docx'];
        const invalidFiles = archivos.filter(file => {
            const fileExtension = file.originalname.split('.').pop().toLowerCase();
            return !allowedExtensions.includes(fileExtension);
        });

        if (invalidFiles.length > 0) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.adjuntarArchivos',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: 'Algunos archivos tienen extensiones no permitidas.'
            }, 'Adjuntar archivos - extensiones inválidas');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'Algunos archivos tienen extensiones no permitidas.'
            });
        }

        // Validar si el chat existe
        const verificarChat = await modelChat.filtrar(idChatWeb);
        if (verificarChat.length > 0) {
            const idChat = verificarChat[0].ID_CHAT;
            const remitente = idChatWeb;
            const estadoMensaje = dataEstatica.configuracion.estadoMensaje.recibido; // No leído
            const tipoMensaje = dataEstatica.configuracion.tipoMensaje.adjuntos; // Adjuntos

            // Crear carpeta para el chat si no existe
            const chatDir = path.join(__dirname, '../../uploads', idChatWeb);
            if (!fs.existsSync(chatDir)) {
                fs.mkdirSync(chatDir, { recursive: true });
            }

            // Mover archivos a la carpeta del chat
            const nuevosEnlaces = archivos.map(file => {
                const filePath = path.join(chatDir, file.originalname);
                fs.renameSync(file.path, filePath);
                return `/${idChatWeb}/${file.originalname}`;
            }).join('|');

            // Obtener enlaces existentes
            const chatData = await modelChat.filtrarEnlaces(idChat);
            const enlacesExistentes = chatData.RUTA_ADJUNTOS && chatData.RUTA_ADJUNTOS !== '-' ? chatData.RUTA_ADJUNTOS : '';

            // Concatenar enlaces
            const enlaces = enlacesExistentes ? `${enlacesExistentes}|${nuevosEnlaces}` : nuevosEnlaces;

            // Regla de negocio: adjuntos enviados por el usuario (estado = Recibido) deben quedar como leídos.
            const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
            const descripcion = 'Archivos adjuntos subidos con éxito.';
            const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
            const responsable = dataEstatica.configuracion.responsable;

            // Crear el registro en tbl_mensaje
            const result = await model.crear(idChat, remitente, estadoMensaje, tipoMensaje, mensaje, enlaces, lectura, descripcion, estadoRegistro, responsable);

            // Actualizar el campo cht_ruta_adjuntos en tbl_chat
            await modelArbolChatBot.actualizarRutaAdjuntos(idChat, enlaces);

            // Enviar los archivos adjuntos en un mensaje
            await modelArbolChatBot.procesarArchivosAdjuntos(idChat, remitente, mensaje);

            // Enviar respuesta
            if (result) {
                // Emitir evento de archivo subido via Socket.IO
                try {
                    const fileData = {
                        archivos: archivos.map(f => ({
                            nombre: f.originalname,
                            tamaño: f.size,
                            tipo: f.mimetype,
                            ruta: `/${idChatWeb}/${f.originalname}`
                        })),
                        totalArchivos: archivos.length
                    };
                    socketEmitter.emitFileUploaded(idChatWeb, fileData, result.insertId || null);
                } catch (emitError) {
                    logger.warn({
                        contexto: 'controller',
                        recurso: 'mensaje.adjuntarArchivos',
                        errorMensaje: emitError.message
                    }, 'Error emitiendo fileUploaded via Socket.IO');
                }

                logger.info({
                    contexto: 'controller',
                    recurso: 'mensaje.adjuntarArchivos',
                    origen: getOrigen(req),
                    destino: getDestino(req),
                    contextoRecurso: getContextoRecurso(req),
                    codigoRespuesta: 200,
                    rta: 'Archivos y mensaje subidos exitosamente.',
                    idChat,
                    totalArchivos: archivos.length
                }, 'Archivos adjuntos procesados exitosamente');
                return res.json({
                    status: 200,
                    type: 'success',
                    title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                    message: 'Archivos y mensaje subidos exitosamente.',
                });
            }
        } else {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.adjuntarArchivos',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: 'El chat no existe en el sistema.',
                idChatWeb
            }, 'Adjuntar archivos - chat no existe');
            res.json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'El chat no existe en el sistema.'
            });
        }
    } catch (error) {
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.adjuntarArchivos',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → adjuntarArchivos');
        res.status(500).json({
            status: 500,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: 'No se pudo adjuntar los archivos, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        });
    }
};

// * LISTAR CONVERSACIÓN COMPLETA
const listarConversacion = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.listarConversacion',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            query: req.query
        }, 'Controller mensaje.controller.js → listarConversacion');
        // todo: Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.listarConversacion',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.listarConversacion');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // todo: Obtener los datos de la petición
        const { idChatWeb, limit, offset } = req.query;

        // todo: Listar mensajes de la conversación con paginación
        const result = await model.listarConversacion(idChatWeb, limit, offset);

        // Verificar que result tenga la estructura correcta (nuevo formato con paginación)
        if (result && result.messages) {
            // todo: Enviar respuesta con metadata de paginación
            logger.info({
                contexto: 'controller',
                recurso: 'mensaje.listarConversacion',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 200,
                rta: 'La conversación se ha listado correctamente en el sistema.',
                totalMensajes: result.messages.length,
                totalDisponible: result.total,
                hasMore: result.hasMore,
                limit: result.limit,
                offset: result.offset,
                idChatWeb
            }, 'Conversación listada exitosamente con paginación');
            
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'La conversación se ha listado correctamente en el sistema.',
                data: result.messages,
                pagination: {
                    total: result.total,
                    limit: result.limit,
                    offset: result.offset,
                    hasMore: result.hasMore,
                    currentPage: Math.floor(result.offset / result.limit) + 1,
                    totalPages: Math.ceil(result.total / result.limit)
                }
            });
        } else {
            // Caso de error o sin resultados (fallback para compatibilidad)
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.listarConversacion',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                idChatWeb,
                result
            }, 'Resultado inesperado o sin mensajes en listarConversacion');
            
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'No se encontraron mensajes en la conversación.',
                data: [],
                pagination: {
                    total: 0,
                    limit: parseInt(limit) || 15,
                    offset: parseInt(offset) || 0,
                    hasMore: false,
                    currentPage: 1,
                    totalPages: 0
                }
            });
        }
    } catch (error) {
        const statusCode = error.statusCode || 500;
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.listarConversacion',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: statusCode,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → listarConversacion');
        const retryAfter = statusCode === 503
            ? (parseInt(process.env.LIMITE_MINUTOS || '1', 10) || 1)
            : undefined;

        const payload = {
            status: statusCode,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: statusCode === 503
                ? 'Servicio temporalmente no disponible. Por favor intenta de nuevo en unos segundos.'
                : 'No se pudo listar la conversación, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        };
        if (retryAfter) payload.retryAfter = retryAfter;
        res.status(statusCode).json(payload);
    }
};

// * OBTENER ÚLTIMO MENSAJE
const ultimoMensaje = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.ultimoMensaje',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            query: req.query
        }, 'Controller mensaje.controller.js → ultimoMensaje');
        
        // todo: Validar los datos
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.ultimoMensaje',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.ultimoMensaje');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: errors.array()[0].msg
            });
        }

        // todo: Obtener los datos de la petición
        const { idChatWeb } = req.query;

        // todo: Obtener el último mensaje
        const result = await model.filtrarUltimoMensaje(idChatWeb);

        if (result) {
            logger.info({
                contexto: 'controller',
                recurso: 'mensaje.ultimoMensaje',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 200,
                rta: 'El último mensaje se ha obtenido correctamente.',
                idChatWeb,
                estadoUltimoMensaje: result.ESTADO
            }, 'Último mensaje obtenido exitosamente');
            
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'El último mensaje se ha obtenido correctamente.',
                data: result
            });
        } else {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.ultimoMensaje',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 404,
                idChatWeb
            }, 'No se encontró último mensaje');
            
            res.json({
                status: 200,
                type: 'success',
                title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
                message: 'No se encontró último mensaje.',
                data: null
            });
        }
    } catch (error) {
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.ultimoMensaje',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → ultimoMensaje');
        res.status(500).json({
            status: 500,
            type: 'error',
            title: 'Thomas Greg y Sons - IDC Exterior Chatbot',
            message: 'No se pudo obtener el último mensaje, por favor intenta de nuevo o comunícate con nosotros.',
            error: error.message
        });
    }
};

// * VIGILAR INACTIVIDAD DEL CHAT
const vigilaInactividadChat = async (req, res) => {
    try {
        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.vigilaInactividadChat',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            body: req.body
        }, 'Controller mensaje.controller.js → vigilaInactividadChat');
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            logger.warn({
                contexto: 'controller',
                recurso: 'mensaje.vigilaInactividadChat',
                origen: getOrigen(req),
                destino: getDestino(req),
                contextoRecurso: getContextoRecurso(req),
                codigoRespuesta: 400,
                rta: errors.array()[0].msg,
                erroresValidacion: errors.array()
            }, 'Error de validación en mensaje.vigilaInactividadChat');
            return res.status(400).json({
                status: 400,
                type: 'warning',
                title: 'Chat Web MinTic',
                message: errors.array()[0].msg
            });
        }

        const { idChatWeb, tiempoInactividad, dispararAlerta } = req.body;

        const chat = await modelChat.filtrar(idChatWeb);

        if (chat.length > 0 && chat[0].GESTION === 'Abierto') {
            // VALIDACIÓN CRÍTICA: Solo disparar inactividad si el último mensaje es del bot (Enviado)
            // Si el último mensaje es del usuario (Recibido), NO activar inactividad
            const ultimoMensaje = await model.filtrarUltimoMensaje(idChatWeb);
            
            if (ultimoMensaje && ultimoMensaje.ESTADO && ultimoMensaje.ESTADO.toLowerCase() === 'recibido') {
                // El último mensaje es del usuario, NO activar inactividad
                logger.info({
                    contexto: 'controller',
                    recurso: 'mensaje.vigilaInactividadChat',
                    idChatWeb,
                    estadoUltimoMensaje: ultimoMensaje.ESTADO,
                    mensaje: 'Inactividad no activada: último mensaje es del usuario (esperando respuesta del bot)'
                }, 'Inactividad bloqueada: último mensaje del usuario');
                
                // Retornar éxito pero sin crear alertas
                const mensajesNoLeidos = await model.listarNoLeido(idChatWeb, dataEstatica.configuracion.lecturaMensaje.leido);
                return res.json({
                    status: 200,
                    type: 'success',
                    title: 'Chat Web MinTic',
                    message: 'Proceso de vigilancia de inactividad completado (último mensaje del usuario).',
                    data: mensajesNoLeidos
                });
            }
            
            // Validar que el último mensaje del bot NO sea de tipo excluido
            if (ultimoMensaje && ultimoMensaje.ESTADO && ultimoMensaje.ESTADO.toLowerCase() === 'enviado') {
                const tipoMensaje = (ultimoMensaje.TIPO || '').toLowerCase();
                const tiposExcluidos = ['fin chat', 'error api', 'formulario'];
                
                if (tiposExcluidos.includes(tipoMensaje)) {
                    // El último mensaje del bot es de un tipo que no debe activar inactividad
                    logger.info({
                        contexto: 'controller',
                        recurso: 'mensaje.vigilaInactividadChat',
                        idChatWeb,
                        tipoUltimoMensaje: ultimoMensaje.TIPO,
                        mensaje: 'Inactividad no activada: último mensaje del bot es de tipo excluido'
                    }, 'Inactividad bloqueada: tipo de mensaje excluido');
                    
                    // Retornar éxito pero sin crear alertas
                    const mensajesNoLeidos = await model.listarNoLeido(idChatWeb, dataEstatica.configuracion.lecturaMensaje.leido);
                    return res.json({
                        status: 200,
                        type: 'success',
                        title: 'Chat Web MinTic',
                        message: 'Proceso de vigilancia de inactividad completado (tipo de mensaje excluido).',
                        data: mensajesNoLeidos
                    });
                }
            }
            
            // Construir nombre completo desde nombres y apellidos
            // Si ambos están disponibles, concatenarlos; si no, usar null
            const nombres = chat[0].NOMBRES || null;
            const apellidos = chat[0].APELLIDOS || null;
            const nombreCliente = (nombres && apellidos) 
                ? `${nombres.trim()} ${apellidos.trim()}`.trim()
                : (nombres ? nombres.trim() : null);

            // Primer aviso a los 2 minutos
            // IMPORTANTE: Solo se dispara DESPUÉS de que el bot haya enviado un mensaje y el usuario no haya respondido
            if (dispararAlerta && tiempoInactividad === 2) {
                const descripcion = `Inactividad de 2 minutos.`;
                await modelArbolChatBot.crearAlertaInactividad(idChatWeb, descripcion, nombreCliente);
                // Emitir alerta via Socket.IO
                try {
                    socketEmitter.emitInactivityAlert(idChatWeb, 2, 'alerta');
                } catch (emitError) {
                    logger.warn({
                        contexto: 'controller',
                        recurso: 'mensaje.vigilaInactividadChat',
                        errorMensaje: emitError.message
                    }, 'Error emitiendo inactivityAlert via Socket.IO');
                }
            }
            // Segundo aviso a los 3 minutos
            else if (dispararAlerta && tiempoInactividad === 3) {
                const descripcion = `Inactividad de 3 minutos.`;
                await modelArbolChatBot.crearAlertaInactividad(idChatWeb, descripcion, nombreCliente);
                // Emitir alerta via Socket.IO
                try {
                    socketEmitter.emitInactivityAlert(idChatWeb, 3, 'alerta');
                } catch (emitError) {
                    logger.warn({
                        contexto: 'controller',
                        recurso: 'mensaje.vigilaInactividadChat',
                        errorMensaje: emitError.message
                    }, 'Error emitiendo inactivityAlert via Socket.IO');
                }
            }
            // Tercer aviso a los 4 minutos
            else if (dispararAlerta && tiempoInactividad === 4) {
                const descripcion = `Inactividad de 4 minutos.`;
                await modelArbolChatBot.crearAlertaInactividad(idChatWeb, descripcion, nombreCliente);
                // Emitir alerta via Socket.IO
                try {
                    socketEmitter.emitInactivityAlert(idChatWeb, 4, 'alerta');
                } catch (emitError) {
                    logger.warn({
                        contexto: 'controller',
                        recurso: 'mensaje.vigilaInactividadChat',
                        errorMensaje: emitError.message
                    }, 'Error emitiendo inactivityAlert via Socket.IO');
                }
            }
            // Cierre del chat a los 5 minutos
            else if (dispararAlerta && tiempoInactividad === 5) {
                // Emitir alerta de cierre via Socket.IO
                try {
                    socketEmitter.emitInactivityAlert(idChatWeb, 5, 'cierre');
                } catch (emitError) {
                    logger.warn({
                        contexto: 'controller',
                        recurso: 'mensaje.vigilaInactividadChat',
                        errorMensaje: emitError.message
                    }, 'Error emitiendo inactivityAlert via Socket.IO');
                }
                // todo: Crear mensaje de cierre por inactividad
                await modelArbolChatBot.crearMensajeCierreInactividad(idChatWeb);

                const descripcion = 'Chat cerrado por inactividad.';

                // todo: Cerrar el chat
                await modelChat.cerrar(
                    idChatWeb,
                    dataEstatica.configuracion.estadoChat.recibido,
                    dataEstatica.configuracion.estadoGestion.cerrado,
                    dataEstatica.arbol.cerradoPorInactividad,
                    dataEstatica.configuracion.controlApi.success,
                    descripcion,
                    dataEstatica.configuracion.estadoRegistro.activo,
                    dataEstatica.configuracion.responsable
                );

                // todo: Consumir servicio de soul chat para notificar cierre de chat, cambiando el estado de START a CLOSE
                const estructuraMensaje = {
                    provider: "web",
                    canal: 3,
                    idChat: chat[0].ID_CHAT,
                    remitente: idChatWeb,
                    estado: "CLOSE",
                    mensaje: descripcion,
                    type: "TEXT",
                    responsable: dataEstatica.configuracion.responsable
                }

                // Sistema de reintentos automáticos para notificar cierre de chat
                let intento = 1;
                const maxIntentos = 5;
                let response = null;
                let error = null;

                while (intento <= maxIntentos) {
                    try {
                        // Consumir servicio de Soul Chat
                        response = await serviceSoulChat.procesarMensajeSoulChat(estructuraMensaje);

                        // Si la respuesta tiene status 200 o 202, éxito
                        if (response.status === 200 || response.status === 202) {
                            break; // Salir del bucle de reintentos
                        } else {
                            // Respuesta con error HTTP, incrementar contador y continuar con el siguiente intento

                            // Si no es el último intento, esperar antes de reintentar
                            if (intento < maxIntentos) {
                                await new Promise(resolve => setTimeout(resolve, 30000)); // Esperar 30 segundos
                            }
                        }
                    } catch (apiError) {
                        // Error de conexión o timeout, incrementar contador y continuar
                        error = apiError;
                        // Si no es el último intento, esperar antes de reintentar
                        if (intento < maxIntentos) {
                            await new Promise(resolve => setTimeout(resolve, 30000)); // Esperar 30 segundos
                        }
                    }

                    intento++;
                }
            }
        }

        const mensajesNoLeidos = await model.listarNoLeido(idChatWeb, dataEstatica.configuracion.lecturaMensaje.leido);

        logger.info({
            contexto: 'controller',
            recurso: 'mensaje.vigilaInactividadChat',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 200,
            rta: 'Proceso de vigilancia de inactividad completado.',
            idChatWeb
        }, 'Vigilancia de inactividad completada');
        res.json({
            status: 200,
            type: 'success',
            title: 'Chat Web MinTic',
            message: 'Proceso de vigilancia de inactividad completado.',
            data: mensajesNoLeidos
        });
    } catch (error) {
        logger.error({
            contexto: 'controller',
            recurso: 'mensaje.vigilaInactividadChat',
            origen: getOrigen(req),
            destino: getDestino(req),
            contextoRecurso: getContextoRecurso(req),
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/controllers/widget/mensaje.controller.js → vigilaInactividadChat');
        res.status(500).json({
            status: 500,
            type: 'error',
            title: 'Chat Web MinTic',
            message: 'Error al vigilar la inactividad del chat.',
            error: error.message
        });
    }
};

// ! EXPORTACIONES
module.exports = {
    crear,
    crearSoulChat,
    listarNoLeido,
    leer,
    adjuntarArchivos,
    listarConversacion,
    ultimoMensaje,
    vigilaInactividadChat,
};