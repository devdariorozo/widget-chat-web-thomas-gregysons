// ! ================================================================================================================================================
// !                                                      MODELOS PARA MENSAJE
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (24 de Enero de 2025)
// @lastModified Ramón Dario Rozo Torres (24 de Enero de 2025)
// @version 1.0.0
// v1/models/widget/mensaje.model.js

// ! REQUIRES
const pool = require('../../config/database.js');
const path = require('path');
require('dotenv').config({ path: './../../.env' });
const logger = require('../../logger');
const socketEmitter = require('../../utils/socketEmitter');
const dataEstatica = require('../../seeds/dataEstatica.js');

// ! MODELOS
// * HELPER: Obtener estado de gestión del chat (Abierto/Cerrado)
const obtenerEstadoGestionChat = async (idChatWeb) => {
    let connMySQL;
    try {
        connMySQL = await pool.getConnection();
        
        // Buscar PRIMERO en tabla activa (más común y rápido)
        let query = `
            SELECT cht_gestion AS GESTION, cht_id AS ID_CHAT
            FROM tbl_chat_activo
            WHERE cht_remitente = ?
            LIMIT 1;
        `;
        let [rows] = await connMySQL.query(query, [idChatWeb]);
        
        // Si no está en activa, buscar en histórica
        if (!rows || rows.length === 0) {
            query = `
                SELECT cht_gestion AS GESTION, cht_id AS ID_CHAT
                FROM tbl_chat
                WHERE cht_remitente = ?
                LIMIT 1;
            `;
            [rows] = await connMySQL.query(query, [idChatWeb]);
        }
        
        if (rows && rows.length > 0) {
            return {
                gestion: rows[0].GESTION || null,
                idChat: rows[0].ID_CHAT || null
            };
        }
        return { gestion: null, idChat: null };
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.obtenerEstadoGestionChat',
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChatWeb }
        }, 'Error obteniendo estado de gestión del chat');
        return { gestion: null, idChat: null };
    } finally {
        if (connMySQL) connMySQL.release();
    }
};

// * HELPER: Obtener estado de gestión del chat por ID_CHAT
const obtenerEstadoGestionChatPorId = async (idChat) => {
    let connMySQL;
    try {
        connMySQL = await pool.getConnection();
        
        // Buscar PRIMERO en tabla activa (más común y rápido)
        let query = `
            SELECT cht_gestion AS GESTION, cht_remitente AS REMITENTE
            FROM tbl_chat_activo
            WHERE cht_id = ?
            LIMIT 1;
        `;
        let [rows] = await connMySQL.query(query, [idChat]);
        
        // Si no está en activa, buscar en histórica
        if (!rows || rows.length === 0) {
            query = `
                SELECT cht_gestion AS GESTION, cht_remitente AS REMITENTE
                FROM tbl_chat
                WHERE cht_id = ?
                LIMIT 1;
            `;
            [rows] = await connMySQL.query(query, [idChat]);
        }
        
        if (rows && rows.length > 0) {
            return {
                gestion: rows[0].GESTION || null,
                remitente: rows[0].REMITENTE || null
            };
        }
        return { gestion: null, remitente: null };
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.obtenerEstadoGestionChatPorId',
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat }
        }, 'Error obteniendo estado de gestión del chat por ID');
        return { gestion: null, remitente: null };
    } finally {
        if (connMySQL) connMySQL.release();
    }
};

// * HELPER: Determinar qué tabla usar según el estado del chat
// Retorna: 'tbl_mensaje_activo' si el chat está abierto, 'tbl_mensaje' si está cerrado o null
const determinarTablaMensaje = (gestion) => {
    // Según dataEstatica, 'Abierto' = chat activo, 'Cerrado' = chat cerrado
    if (gestion === 'Abierto') {
        return 'tbl_mensaje_activo';
    } else if (gestion === 'Cerrado') {
        return 'tbl_mensaje';
    }
    // Si no sabemos el estado, usar tabla histórica por defecto (más seguro)
    return 'tbl_mensaje';
};
// * NORMALIZAR CONTENIDO PARA EVITAR DUPLICADOS
const normalizarContenido = (contenido) => {
    if (!contenido) return '';
    // Eliminar tags HTML, espacios y saltos de línea
    return contenido
        .replace(/<[^>]*>/g, '') // Quitar HTML
        .replace(/\s+/g, ' ')   // Un solo espacio
        .trim()
        .toLowerCase();         // Ignorar mayúsculas/minúsculas
};

// * VERIFICAR MENSAJE RECIENTE (EVITAR DUPLICADOS)
const existeMensajeReciente = async (idChat, remitente, tipoMensaje, contenido, segundos = 10) => {
    let connMySQL;
    try {
        // Obtener estado del chat
        const estadoChat = await obtenerEstadoGestionChatPorId(idChat);
        const tablaMensaje = determinarTablaMensaje(estadoChat.gestion);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        const contenidoNormalizado = normalizarContenido(contenido);
        
        // Consultar en la tabla correspondiente
        const query = `
            SELECT msg_id, msg_contenido
            FROM ${tablaMensaje}
            WHERE msg_fk_id_chat = ?
              AND msg_remitente = ?
              AND msg_tipo = ?
              AND msg_fecha >= (NOW() - INTERVAL ? SECOND)
            ORDER BY msg_id DESC
            LIMIT 5;
        `;
        const [rows] = await connMySQL.query(query, [idChat, remitente, tipoMensaje, segundos]);
        
        // Si el chat está abierto, también buscar en tabla histórica (por si hay mensajes recientes migrados)
        if (estadoChat.gestion === 'Abierto') {
            const queryHist = `
                SELECT msg_id, msg_contenido
                FROM tbl_mensaje
                WHERE msg_fk_id_chat = ?
                  AND msg_remitente = ?
                  AND msg_tipo = ?
                  AND msg_fecha >= (NOW() - INTERVAL ? SECOND)
                ORDER BY msg_id DESC
                LIMIT 5;
            `;
            const [rowsHist] = await connMySQL.query(queryHist, [idChat, remitente, tipoMensaje, segundos]);
            rows.push(...rowsHist);
        }
        
        // Comparar normalizado
        return rows.some(row => normalizarContenido(row.msg_contenido) === contenidoNormalizado);
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.existeMensajeReciente',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat, remitente, tipoMensaje, segundos }
        }, 'Error en v1/models/widget/mensaje.model.js → existeMensajeReciente');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * CREAR
const crear = async (idChat, remitente, estadoMensaje, tipoMensaje, contenido, enlaces, lectura, descripcion, estadoRegistro, responsable, estadoGestionChat = null) => {
    let connMySQL;
    try {
        // Regla de negocio:
        // Los mensajes creados por el usuario llegan con estado "Recibido".
        // En el widget, ese mensaje ya fue visualizado por el usuario, por lo que debe persistirse como "Leido".
        if (typeof estadoMensaje === 'string' && estadoMensaje.trim().toLowerCase() === 'recibido') {
            lectura = 'Leido';
        }

        // OPTIMIZACIÓN: Si ya conocemos el estado del chat, usarlo directamente
        // Esto evita consultas redundantes cuando se crean múltiples mensajes después de crear un chat
        let estadoChat;
        if (estadoGestionChat) {
            estadoChat = { gestion: estadoGestionChat, idChat: idChat };
        } else {
            // Solo consultar si no se proporcionó el estado
            estadoChat = await obtenerEstadoGestionChatPorId(idChat);
            // Si no se encontró por ID, intentar por remitente (fallback)
            if (!estadoChat.gestion) {
                estadoChat = await obtenerEstadoGestionChat(remitente);
            }
        }
        const tablaMensaje = determinarTablaMensaje(estadoChat.gestion);
        
        // OPTIMIZACIÓN: Log solo en modo debug para reducir overhead bajo alta carga
        // Comentado para mejorar rendimiento con 400+ usuarios simultáneos
        // logger.info({
        //     contexto: 'model',
        //     recurso: 'mensaje.crear',
        //     idChat,
        //     remitente,
        //     estadoGestion: estadoChat.gestion,
        //     tablaUsada: tablaMensaje,
        //     idChatObtenido: estadoChat.idChat
        // }, `Creando mensaje - Chat estado: ${estadoChat.gestion || 'NO_ENCONTRADO'}, Tabla: ${tablaMensaje}`);
        
        // OPTIMIZACIÓN CRÍTICA: Usar UNA SOLA conexión para verificar duplicados E insertar mensaje
        // Esto reduce a la mitad el uso de conexiones bajo alta carga
        // todo: Obtener conexión del pool (una sola vez para ambas operaciones)
        connMySQL = await pool.getConnection();
        
        // OPTIMIZACIÓN DE RENDIMIENTO: Verificación de duplicados solo para mensajes del usuario
        // Los mensajes del sistema (saludo, formulario, etc.) no necesitan verificación de duplicados
        // Esto mejora significativamente el rendimiento bajo alta carga (400+ usuarios simultáneos)
        const esMensajeUsuario = estadoMensaje && estadoMensaje.toLowerCase() === 'recibido';
        const permitirDuplicado =
            (typeof contenido === 'string' &&
                (contenido.includes('alertaErrorAPIArbol') || contenido.includes('alertaInactividadArbol')));
        
        // Solo verificar duplicados para mensajes del usuario (no para mensajes del sistema como saludo/formulario)
        if (esMensajeUsuario && !permitirDuplicado) {
            // OPTIMIZACIÓN: Verificar duplicados solo en la tabla correspondiente al estado del chat
            // Esto reduce consultas innecesarias y mejora la concurrencia
            // Usar la misma conexión obtenida arriba (no crear otra)
            
            const contenidoNormalizado = normalizarContenido(contenido);
            
            // Usar solo la tabla correspondiente al estado del chat (ya obtenido arriba)
            const tablaMensajeParaDuplicados = tablaMensaje;
            
            // OPTIMIZACIÓN: Solo consultar en la tabla relevante, no en ambas
            // Reducir límite de 20 a 5 mensajes recientes (suficiente para verificar duplicados)
            const queryDuplicados = `
                SELECT msg_contenido, msg_remitente, msg_fecha
                FROM ${tablaMensajeParaDuplicados}
                WHERE msg_fk_id_chat = ?
                ORDER BY msg_fecha DESC, msg_id DESC
                LIMIT 5;
            `;
            const [recentMessages] = await connMySQL.query(queryDuplicados, [idChat]);
            
            // Buscar el último mensaje del mismo remitente
            // Si tiene el mismo contenido, bloquearlo
            // Si hay mensajes de otros remitentes antes, permitirlo
            for (let i = 0; i < recentMessages.length; i++) {
                const msg = recentMessages[i];
                
                // Si encontramos un mensaje del mismo remitente
                if (msg.msg_remitente === remitente) {
                    const msgContenidoNormalizado = normalizarContenido(msg.msg_contenido);
                    // Si el contenido es idéntico, bloquearlo (es un duplicado consecutivo)
                    if (msgContenidoNormalizado === contenidoNormalizado) {
                        // NO liberar conexión aquí, se liberará en el finally
                        logger.warn({
                            contexto: 'model',
                            recurso: 'mensaje.crear',
                            idChat,
                            remitente,
                            contenido: contenido.substring(0, 50)
                        }, 'Mensaje duplicado bloqueado: último mensaje del mismo remitente tiene contenido idéntico');
                        return false;
                    } else {
                        // Si encontramos un mensaje del mismo remitente pero con contenido diferente,
                        // significa que el usuario cambió de mensaje, así que permitimos el nuevo mensaje
                        break;
                    }
                }
                // Si encontramos un mensaje de otro remitente antes de encontrar uno del mismo remitente,
                // significa que hay mensajes intermedios, así que permitimos el duplicado
            }
            // Continuar con la inserción usando la misma conexión (no liberar aquí)
        }

        // OPTIMIZACIÓN: Query simplificada sin SET para mejor rendimiento
        const query = `
            INSERT INTO ${tablaMensaje} (
                msg_fk_id_chat, msg_remitente, msg_estado, msg_tipo, msg_contenido,
                msg_enlaces, msg_lectura, msg_descripcion, msg_registro, msg_responsable
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `;
        // todo: Ejecutar la sentencia y retornar respuesta
        const [result] = await connMySQL.query(query, [idChat, remitente, estadoMensaje, tipoMensaje, contenido, enlaces, lectura, descripcion, estadoRegistro, responsable]);

        // OPTIMIZACIÓN: Log solo en modo debug para reducir overhead bajo alta carga
        // Comentado para mejorar rendimiento con 400+ usuarios simultáneos
        // if (result && result.insertId) {
        //     logger.info({
        //         contexto: 'model',
        //         recurso: 'mensaje.crear',
        //         idChat,
        //         remitente,
        //         messageId: result.insertId,
        //         tablaUsada: tablaMensaje,
        //         estadoGestion: estadoChat.gestion
        //     }, `Mensaje creado exitosamente en ${tablaMensaje} con ID: ${result.insertId}`);
        // }

        // Emitir mensaje via Socket.IO si se creó exitosamente
        // Nota: La emisión se hace usando remitente (idChatWeb) como chatId para el room
        // El remitente es el idChatWeb que se usa para identificar el chat en Socket.IO
        if (result) {
            try {
                // Obtener datos completos del mensaje para emitir
                const messageData = {
                    ID_MENSAJE: result.insertId || Date.now().toString(),
                    FECHA: new Date().toISOString(),
                    ID_CHAT: idChat,
                    REMITE: remitente,
                    ESTADO: estadoMensaje,
                    TIPO: tipoMensaje,
                    CONTENIDO: contenido,
                    ENLACES: enlaces,
                    LECTURA: lectura,
                    DESCRIPCION: descripcion,
                    REGISTRO: estadoRegistro,
                    ACTUALIZACION: new Date().toISOString()
                };
                
                // Emitir usando remitente (idChatWeb) como identificador del room
                socketEmitter.emitNewMessage(remitente, messageData);
                
                logger.info({
                    contexto: 'model',
                    recurso: 'mensaje.crear',
                    idChat,
                    remitente,
                    messageId: messageData.ID_MENSAJE,
                    tipoMensaje
                }, 'Mensaje emitido via Socket.IO');
            } catch (emitError) {
                logger.error({
                    contexto: 'model',
                    recurso: 'mensaje.crear',
                    errorMensaje: emitError.message,
                    errorStack: emitError.stack,
                    idChat,
                    remitente
                }, 'Error emitiendo mensaje via Socket.IO');
            }
        }

        return result;
    } catch (error) {
        // Manejo mejorado de errores específicos
        let errorCode = 500;
        let errorMessage = error.message;
        
        // Detectar errores de timeout o conexión
        if (error.code === 'ER_LOCK_WAIT_TIMEOUT' || error.code === 'PROTOCOL_CONNECTION_LOST' || error.code === 'ECONNRESET') {
            errorCode = 503; // Service Unavailable
            errorMessage = 'Servicio temporalmente no disponible, por favor intenta de nuevo';
        } else if (error.code === 'ER_DUP_ENTRY') {
            errorCode = 409; // Conflict
            errorMessage = 'El mensaje ya existe en el sistema';
        }
        
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.crear',
            codigoRespuesta: errorCode,
            errorMensaje: errorMessage,
            errorCode: error.code,
            errorStack: error.stack,
            parametros: { idChat, remitente, estadoMensaje, tipoMensaje }
        }, 'Error en v1/models/widget/mensaje.model.js → crear');
        
        // Re-lanzar error con código mejorado
        const enhancedError = new Error(errorMessage);
        enhancedError.code = error.code;
        enhancedError.statusCode = errorCode;
        throw enhancedError;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) {
            try {
                connMySQL.release();
            } catch (releaseError) {
                // Ignorar errores al liberar conexión
            }
        }
    }
};

// * CREAR MENSAJE DESDE SOUL CHAT  
const crearSoulChat = async (idChat, remitente, estado, tipo, contenido, enlaces, lectura, descripcion, registro, responsable) => {
    let connMySQL;
    try {
        // Obtener estado del chat para determinar qué tabla usar
        const estadoChat = await obtenerEstadoGestionChatPorId(idChat);
        const tablaMensaje = determinarTablaMensaje(estadoChat.gestion);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL - Usar la tabla determinada según el estado del chat
        const query = `
            INSERT INTO
                ${tablaMensaje}
            SET
                msg_fk_id_chat = ?,
                msg_remitente = ?,
                msg_estado = ?,
                msg_tipo = ?,
                msg_contenido = ?,
                msg_enlaces = ?,
                msg_lectura = ?,
                msg_descripcion = ?,
                msg_registro = ?,
                msg_responsable = ?;
        `;

        // todo: Ejecutar la sentencia y retornar respuesta
        const [result] = await connMySQL.query(query, [idChat, remitente, estado, tipo, contenido, enlaces, lectura, descripcion, registro, responsable]);
        
        // Emitir mensaje via Socket.IO si se creó exitosamente
        if (result) {
            try {
                    
                // Emitir el mensaje
                socketEmitter.emitNewMessage(idChat, {
                    ID_MENSAJE: result.insertId || Date.now().toString(),
                    FECHA: new Date(),
                    ID_CHAT: idChat,
                    REMITE: remitente,
                    ESTADO: estado,
                    TIPO: tipo,
                    CONTENIDO: contenido
                });
                
                logger.info({
                    contexto: 'model',
                    recurso: 'mensaje.crearSoulChat',
                    idChat,
                    remitente,
                    idChat,
                    tipo
                }, 'Mensaje Soul Chat emitido via Socket.IO');
            } catch (emitError) {
                logger.error({
                    contexto: 'model',
                    recurso: 'mensaje.crearSoulChat',
                    errorMensaje: emitError.message,
                    errorStack: emitError.stack,
                    idChat,
                    remitente
                }, 'Error emitiendo mensaje Soul Chat via Socket.IO');
            }
        }
        
        return result;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.crearSoulChat',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat, remitente, estado, tipo }
        }, 'Error en v1/models/widget/mensaje.model.js → crearSoulChat');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * LISTAR NO LEÍDOS
const listarNoLeido = async (idChatWeb, lectura) => {
    let connMySQL;
    try {
        // Obtener estado del chat para determinar qué tabla usar
        const estadoChat = await obtenerEstadoGestionChat(idChatWeb);
        const tablaMensaje = determinarTablaMensaje(estadoChat.gestion);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL - Consultar en tabla activa (optimizada para chats abiertos)
        // Para chats activos, solo consultamos en tbl_mensaje_activo (mucho más rápido)
        const query = `
            SELECT
                msg_id AS ID_MENSAJE,
                msg_fecha AS FECHA,
                msg_fk_id_chat AS ID_CHAT,
                msg_remitente AS REMITE,
                msg_estado AS ESTADO,
                msg_tipo AS TIPO,
                msg_contenido AS CONTENIDO,
                msg_enlaces AS ENLACES,
                msg_lectura AS LECTURA,
                msg_descripcion AS DESCRIPCION,
                msg_registro AS REGISTRO,
                msg_actualizacion AS ACTUALIZACION
            FROM
                ${tablaMensaje}
            WHERE
                msg_remitente = ?
            AND 
                msg_lectura = ?
            ORDER BY msg_fecha DESC, msg_id DESC
            LIMIT 10;
        `;

        // todo: Ejecutar la sentencia y retornar respuesta
        const [rows] = await connMySQL.query(query, [idChatWeb, lectura]);
        return rows;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.listarNoLeido',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChatWeb, lectura }
        }, 'Error en v1/models/widget/mensaje.model.js → listarNoLeido');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * LEER
const leer = async (idMensaje, lectura) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Primero intentar actualizar en tabla activa (más común)
        let query = `
            UPDATE tbl_mensaje_activo
            SET msg_lectura = ?
            WHERE msg_id = ?;
        `;
        let [result] = await connMySQL.query(query, [lectura, idMensaje]);
        
        let tablaUsada = 'tbl_mensaje_activo';
        
        // Si no se actualizó ningún registro en la tabla activa, intentar en la tabla histórica
        if (result.affectedRows === 0) {
            query = `
                UPDATE tbl_mensaje
                SET msg_lectura = ?
                WHERE msg_id = ?;
            `;
            [result] = await connMySQL.query(query, [lectura, idMensaje]);
            tablaUsada = 'tbl_mensaje';
        }

        // Log para debugging
        if (result.affectedRows > 0) {
            logger.info({
                contexto: 'model',
                recurso: 'mensaje.leer',
                idMensaje,
                lectura,
                tablaUsada,
                affectedRows: result.affectedRows
            }, `Mensaje marcado como "${lectura}" en ${tablaUsada}`);
        } else {
            logger.warn({
                contexto: 'model',
                recurso: 'mensaje.leer',
                idMensaje,
                lectura
            }, `No se encontró el mensaje para marcar como leído (ID: ${idMensaje})`);
        }

        // todo: Retornar respuesta
        return result;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.leer',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idMensaje, lectura }
        }, 'Error en v1/models/widget/mensaje.model.js → leer');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * LISTAR CONVERSACIÓN COMPLETA (Con paginación)
// Parámetros opcionales: limit (default: 15), offset (default: 0)
// Retorna: { messages: [], total: number, hasMore: boolean }
const listarConversacion = async (idChatWeb, limit = 15, offset = 0) => {
    let connMySQL;
    try {
        // Validar y normalizar parámetros
        const limitNum = Math.max(1, Math.min(parseInt(limit) || 15, 100)); // Entre 1 y 100
        const offsetNum = Math.max(0, parseInt(offset) || 0);
        
        // Obtener estado del chat
        const estadoChat = await obtenerEstadoGestionChat(idChatWeb);
        const idChat = estadoChat.idChat;
        
        if (!idChat) {
            logger.warn({
                contexto: 'model',
                recurso: 'mensaje.listarConversacion',
                idChatWeb
            }, 'Chat no encontrado para listar conversación - retornando lista vacía');
            return { messages: [], total: 0, hasMore: false, limit: limitNum, offset: offsetNum };
        }
        
        // Log para debugging
        logger.info({
            contexto: 'model',
            recurso: 'mensaje.listarConversacion',
            idChatWeb,
            idChat,
            gestion: estadoChat.gestion,
            limit: limitNum,
            offset: offsetNum
        }, `Listando conversación para chat ${idChatWeb} (ID_CHAT: ${idChat})`);
        
        // Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Primero contar el total de mensajes para saber si hay más
        let countQuery;
        let countParams;
        
        if (estadoChat.gestion === 'Abierto') {
            // Chat activo: contar en ambas tablas y sumar (evitando duplicados)
            // Usamos UNION para eliminar duplicados antes de contar
            // IMPORTANTE: Filtrar también por msg_remitente para asegurar que solo cuente mensajes del chat actual
            countQuery = `
                SELECT COUNT(*) as total
                FROM (
                    SELECT msg_id FROM tbl_mensaje_activo WHERE msg_fk_id_chat = ? AND msg_remitente = ?
                    UNION
                    SELECT msg_id FROM tbl_mensaje WHERE msg_fk_id_chat = ? AND msg_remitente = ?
                ) AS combined;
            `;
            countParams = [idChat, idChatWeb, idChat, idChatWeb];
        } else {
            // Chat cerrado: solo tabla histórica
            // IMPORTANTE: Filtrar también por msg_remitente para asegurar que solo cuente mensajes del chat actual
            countQuery = `
                SELECT COUNT(*) as total
                FROM tbl_mensaje
                WHERE msg_fk_id_chat = ? AND msg_remitente = ?;
            `;
            countParams = [idChat, idChatWeb];
        }
        
        const [countResult] = await connMySQL.query(countQuery, countParams);
        const total = countResult[0]?.total || 0;
        const hasMore = (offsetNum + limitNum) < total;

        // Si el chat está abierto, consultar ambas tablas y combinar
        // Si está cerrado, solo consultar tabla histórica
        let query;
        let params;
        
        if (estadoChat.gestion === 'Abierto') {
            // Chat activo: unir ambas tablas (activos + históricos recientes)
            // Para paginación eficiente, primero unimos y luego limitamos
            query = `
                (
                    SELECT
                        msg_id AS ID_MENSAJE,
                        msg_fecha AS FECHA,
                        msg_fk_id_chat AS ID_CHAT,
                        msg_remitente AS REMITE,
                        msg_estado AS ESTADO,
                        msg_tipo AS TIPO,
                        msg_contenido AS CONTENIDO,
                        msg_enlaces AS ENLACES,
                        msg_lectura AS LECTURA,
                        msg_descripcion AS DESCRIPCION,
                        msg_registro AS REGISTRO,
                        msg_actualizacion AS ACTUALIZACION
                    FROM tbl_mensaje_activo
                    WHERE msg_fk_id_chat = ? AND msg_remitente = ?
                )
                UNION ALL
                (
                    SELECT
                        msg_id AS ID_MENSAJE,
                        msg_fecha AS FECHA,
                        msg_fk_id_chat AS ID_CHAT,
                        msg_remitente AS REMITE,
                        msg_estado AS ESTADO,
                        msg_tipo AS TIPO,
                        msg_contenido AS CONTENIDO,
                        msg_enlaces AS ENLACES,
                        msg_lectura AS LECTURA,
                        msg_descripcion AS DESCRIPCION,
                        msg_registro AS REGISTRO,
                        msg_actualizacion AS ACTUALIZACION
                    FROM tbl_mensaje
                    WHERE msg_fk_id_chat = ? AND msg_remitente = ?
                )
                ORDER BY FECHA ASC, ID_MENSAJE ASC
                LIMIT ? OFFSET ?;
            `;
            params = [idChat, idChatWeb, idChat, idChatWeb, limitNum, offsetNum];
        } else {
            // Chat cerrado: solo tabla histórica
            query = `
                SELECT
                    msg_id AS ID_MENSAJE,
                    msg_fecha AS FECHA,
                    msg_fk_id_chat AS ID_CHAT,
                    msg_remitente AS REMITE,
                    msg_estado AS ESTADO,
                    msg_tipo AS TIPO,
                    msg_contenido AS CONTENIDO,
                    msg_enlaces AS ENLACES,
                    msg_lectura AS LECTURA,
                    msg_descripcion AS DESCRIPCION,
                    msg_registro AS REGISTRO,
                    msg_actualizacion AS ACTUALIZACION
                FROM tbl_mensaje
                WHERE msg_fk_id_chat = ? AND msg_remitente = ?
                ORDER BY msg_fecha ASC, msg_id ASC
                LIMIT ? OFFSET ?;
            `;
            params = [idChat, idChatWeb, limitNum, offsetNum];
        }

        // Ejecutar la sentencia
        const [rows] = await connMySQL.query(query, params);

        // Eliminar duplicados (por si algún mensaje está en ambas tablas durante migración)
        // Y verificar adicionalmente que todos los mensajes pertenecen al remitente correcto
        const uniqueRows = [];
        const seenIds = new Set();
        for (const row of rows) {
            // Validación adicional: asegurar que el mensaje pertenece al remitente correcto
            if (row.REMITE !== idChatWeb) {
                logger.warn({
                    contexto: 'model',
                    recurso: 'mensaje.listarConversacion',
                    idChatWeb,
                    mensajeRemitente: row.REMITE,
                    mensajeId: row.ID_MENSAJE
                }, `Mensaje con remitente diferente detectado y filtrado: ${row.REMITE} != ${idChatWeb}`);
                continue; // Saltar mensajes que no pertenecen a este chat
            }
            
            if (!seenIds.has(row.ID_MENSAJE)) {
                seenIds.add(row.ID_MENSAJE);
                uniqueRows.push(row);
            }
        }
        
        // Ordenar nuevamente por fecha y ID después de eliminar duplicados (más antiguos primero)
        // Usar ID como criterio secundario para garantizar orden correcto con timestamps idénticos
        // CRÍTICO: Orden ASC para que el saludo (más antiguo) aparezca antes que el formulario (más reciente)
        uniqueRows.sort((a, b) => {
            const fechaDiff = new Date(a.FECHA) - new Date(b.FECHA);
            if (fechaDiff !== 0) return fechaDiff;
            return a.ID_MENSAJE - b.ID_MENSAJE; // Ordenar por ID ASC si las fechas son iguales
        });

        return {
            messages: uniqueRows,
            total: total,
            hasMore: hasMore,
            limit: limitNum,
            offset: offsetNum
        };
    } catch (error) {
        // Capturar el error y propagar cuando es un problema de DB/infra.
        let errorCode = 500;
        let errorMessage = error.message;

        const msg = (error && error.message ? String(error.message) : '').toLowerCase();
        const esProblemaInfra =
            error.code === 'ER_LOCK_WAIT_TIMEOUT' ||
            error.code === 'ER_LOCK_DEADLOCK' ||
            error.code === 'PROTOCOL_CONNECTION_LOST' ||
            error.code === 'ECONNRESET' ||
            error.code === 'ECONNREFUSED' ||
            error.code === 'ETIMEDOUT' ||
            error.code === 'EHOSTUNREACH' ||
            error.code === 'ENETUNREACH' ||
            msg.includes('timeout esperando conexión') ||
            msg.includes('cola de conexiones llena');

        if (esProblemaInfra) {
            errorCode = 503;
            errorMessage = 'Servicio temporalmente no disponible, por favor intenta de nuevo';
        }

        logger.error({
            contexto: 'model',
            recurso: 'mensaje.listarConversacion',
            codigoRespuesta: errorCode,
            errorMensaje: errorMessage,
            errorCode: error.code,
            errorStack: error.stack,
            parametros: { idChatWeb, limit, offset }
        }, 'Error en v1/models/widget/mensaje.model.js → listarConversacion');

        const enhancedError = new Error(errorMessage);
        enhancedError.code = error.code;
        enhancedError.statusCode = errorCode;
        throw enhancedError;
    } finally {
        // Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * FILTRAR ULTIMO MENSAJE
const filtrarUltimoMensaje = async (idChatWeb) => {
    let connMySQL;
    try {
        // Obtener estado del chat
        const estadoChat = await obtenerEstadoGestionChat(idChatWeb);
        const tablaMensaje = determinarTablaMensaje(estadoChat.gestion);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        let query;
        let params;
        
        // Si el chat está abierto, buscar en ambas tablas y tomar el más reciente
        if (estadoChat.gestion === 'Abierto') {
            query = `
                (
                    SELECT
                        msg_id AS ID_MENSAJE,
                        msg_fecha AS FECHA,
                        msg_fk_id_chat AS ID_CHAT,
                        msg_remitente AS REMITE,
                        msg_estado AS ESTADO,
                        msg_tipo AS TIPO,
                        msg_contenido AS CONTENIDO,
                        msg_enlaces AS ENLACES,
                        msg_lectura AS LECTURA,
                        msg_descripcion AS DESCRIPCION,
                        msg_registro AS REGISTRO,
                        msg_actualizacion AS ACTUALIZACION
                    FROM tbl_mensaje_activo
                    WHERE msg_remitente = ?
                    ORDER BY msg_id DESC
                    LIMIT 1
                )
                UNION ALL
                (
                    SELECT
                        msg_id AS ID_MENSAJE,
                        msg_fecha AS FECHA,
                        msg_fk_id_chat AS ID_CHAT,
                        msg_remitente AS REMITE,
                        msg_estado AS ESTADO,
                        msg_tipo AS TIPO,
                        msg_contenido AS CONTENIDO,
                        msg_enlaces AS ENLACES,
                        msg_lectura AS LECTURA,
                        msg_descripcion AS DESCRIPCION,
                        msg_registro AS REGISTRO,
                        msg_actualizacion AS ACTUALIZACION
                    FROM tbl_mensaje
                    WHERE msg_remitente = ?
                    ORDER BY msg_id DESC
                    LIMIT 1
                )
                ORDER BY ID_MENSAJE DESC
                LIMIT 1;
            `;
            params = [idChatWeb, idChatWeb];
        } else {
            // Chat cerrado: solo tabla histórica
            query = `
                SELECT
                    msg_id AS ID_MENSAJE,
                    msg_fecha AS FECHA,
                    msg_fk_id_chat AS ID_CHAT,
                    msg_remitente AS REMITE,
                    msg_estado AS ESTADO,
                    msg_tipo AS TIPO,
                    msg_contenido AS CONTENIDO,
                    msg_enlaces AS ENLACES,
                    msg_lectura AS LECTURA,
                    msg_descripcion AS DESCRIPCION,
                    msg_registro AS REGISTRO,
                    msg_actualizacion AS ACTUALIZACION
                FROM tbl_mensaje
                WHERE msg_remitente = ?
                ORDER BY msg_id DESC
                LIMIT 1;
            `;
            params = [idChatWeb];
        }

        const [rows] = await connMySQL.query(query, params);
        return rows[0] || null;
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.filtrarUltimoMensaje',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChatWeb }
        }, 'Error en v1/models/widget/mensaje.model.js → filtrarUltimoMensaje');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};



// * MIGRAR MENSAJES ACTIVOS A HISTÓRICOS (Al cerrar un chat)
// IMPORTANTE: idChatActivo es el ID del chat en tbl_chat_activo
// nuevoIdChat es el ID generado en tbl_chat por AUTO_INCREMENT
// Los mensajes deben actualizar msg_fk_id_chat al nuevoIdChat
const migrarMensajesActivosAHistoricos = async (idChatActivo, nuevoIdChat) => {
    let connMySQL;
    try {
        logger.info({
            contexto: 'model',
            recurso: 'mensaje.migrarMensajesActivosAHistoricos',
            idChatActivo,
            nuevoIdChat
        }, `Iniciando migración de mensajes activos a históricos: chat activo ${idChatActivo} → chat histórico ${nuevoIdChat}`);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();
        
        // Iniciar transacción para asegurar atomicidad
        await connMySQL.beginTransaction();
        
        try {
            // Verificar si hay mensajes activos para este chat activo
            const queryVerificar = `
                SELECT COUNT(*) as total
                FROM tbl_mensaje_activo
                WHERE msg_fk_id_chat = ?;
            `;
            const [verificar] = await connMySQL.query(queryVerificar, [idChatActivo]);
            const totalMensajes = verificar[0].total || 0;
            
            logger.info({
                contexto: 'model',
                recurso: 'mensaje.migrarMensajesActivosAHistoricos',
                idChatActivo,
                nuevoIdChat,
                totalMensajes
            }, `Encontrados ${totalMensajes} mensajes activos para migrar con nuevo ID chat ${nuevoIdChat}`);
            
            if (totalMensajes === 0) {
                // No hay mensajes para migrar
                await connMySQL.commit();
                logger.info({
                    contexto: 'model',
                    recurso: 'mensaje.migrarMensajesActivosAHistoricos',
                    idChatActivo,
                    nuevoIdChat
                }, 'No hay mensajes activos para migrar');
                return {
                    success: true,
                    mensajesMigrados: 0,
                    message: 'No hay mensajes activos para migrar'
                };
            }
            
            // Migrar mensajes de tbl_mensaje_activo a tbl_mensaje
            // IMPORTANTE: Con la nueva lógica de creación, el ID del chat es el mismo desde el inicio
            // idChatActivo === nuevoIdChat (mismo ID en ambas tablas)
            // Solo necesitamos migrar los mensajes manteniendo el mismo msg_fk_id_chat
            // Ordenar por fecha ASC (del más antiguo al más reciente) para mantener orden cronológico
            const queryMigrar = `
                INSERT INTO tbl_mensaje (
                    msg_fk_id_chat,
                    msg_remitente,
                    msg_estado,
                    msg_tipo,
                    msg_contenido,
                    msg_enlaces,
                    msg_lectura,
                    msg_descripcion,
                    msg_registro,
                    msg_responsable,
                    msg_fecha,
                    msg_actualizacion
                )
                SELECT
                    ? as msg_fk_id_chat,  -- Mismo ID (idChatActivo === nuevoIdChat)
                    msg_remitente,
                    msg_estado,
                    msg_tipo,
                    msg_contenido,
                    msg_enlaces,
                    msg_lectura,
                    msg_descripcion,
                    msg_registro,
                    msg_responsable,
                    msg_fecha,
                    msg_actualizacion
                FROM tbl_mensaje_activo
                WHERE msg_fk_id_chat = ?  -- ID del chat (mismo en ambas tablas)
                ORDER BY msg_fecha ASC, msg_id ASC;
            `;
            
            // nuevoIdChat === idChatActivo (mismo ID desde la creación)
            const [resultMigrar] = await connMySQL.query(queryMigrar, [nuevoIdChat, idChatActivo]);
            const mensajesMigrados = resultMigrar.affectedRows || 0;
            
            // Eliminar mensajes de la tabla activa (usando el ID antiguo del chat activo)
            const queryEliminar = `
                DELETE FROM tbl_mensaje_activo
                WHERE msg_fk_id_chat = ?;
            `;
            await connMySQL.query(queryEliminar, [idChatActivo]);
            
            // Confirmar transacción
            await connMySQL.commit();
            
            logger.info({
                contexto: 'model',
                recurso: 'mensaje.migrarMensajesActivosAHistoricos',
                idChatActivo,
                nuevoIdChat,
                mensajesMigrados
            }, `Migrados ${mensajesMigrados} mensajes activos a históricos: chat activo ${idChatActivo} → chat histórico ${nuevoIdChat}`);
            
            return {
                success: true,
                mensajesMigrados,
                idChatActivo,
                nuevoIdChat,
                message: `Se migraron ${mensajesMigrados} mensajes exitosamente de chat activo ${idChatActivo} a chat histórico ${nuevoIdChat}`
            };
            
        } catch (error) {
            // Rollback en caso de error
            await connMySQL.rollback();
            throw error;
        }
        
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.migrarMensajesActivosAHistoricos',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat }
        }, 'Error en v1/models/widget/mensaje.model.js → migrarMensajesActivosAHistoricos');
        return {
            success: false,
            mensajesMigrados: 0,
            message: error.message
        };
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * FILTRAR ULTIMO MENSAJE ENVIADO
const filtrarUltimoMensajeEnviado = async (idChatWeb, estadoMensaje, tipoMensaje) => {
    let connMySQL;
    try {
        // Obtener estado del chat
        const estadoChat = await obtenerEstadoGestionChat(idChatWeb);
        const tablaMensaje = determinarTablaMensaje(estadoChat.gestion);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        let query;
        let params;
        
        // Si el chat está abierto, buscar en ambas tablas
        if (estadoChat.gestion === 'Abierto') {
            query = `
                (
                    SELECT
                        msg_id AS ID_MENSAJE,
                        msg_fecha AS FECHA,
                        msg_fk_id_chat AS ID_CHAT,
                        msg_remitente AS REMITE,
                        msg_estado AS ESTADO,
                        msg_tipo AS TIPO,
                        msg_contenido AS CONTENIDO,
                        msg_enlaces AS ENLACES,
                        msg_lectura AS LECTURA,
                        msg_descripcion AS DESCRIPCION,
                        msg_registro AS REGISTRO,
                        msg_actualizacion AS ACTUALIZACION
                    FROM tbl_mensaje_activo
                    WHERE msg_remitente = ?
                      AND msg_estado = ?
                      AND msg_tipo != ?
                    ORDER BY msg_id DESC
                    LIMIT 1
                )
                UNION ALL
                (
                    SELECT
                        msg_id AS ID_MENSAJE,
                        msg_fecha AS FECHA,
                        msg_fk_id_chat AS ID_CHAT,
                        msg_remitente AS REMITE,
                        msg_estado AS ESTADO,
                        msg_tipo AS TIPO,
                        msg_contenido AS CONTENIDO,
                        msg_enlaces AS ENLACES,
                        msg_lectura AS LECTURA,
                        msg_descripcion AS DESCRIPCION,
                        msg_registro AS REGISTRO,
                        msg_actualizacion AS ACTUALIZACION
                    FROM tbl_mensaje
                    WHERE msg_remitente = ?
                      AND msg_estado = ?
                      AND msg_tipo != ?
                    ORDER BY msg_id DESC
                    LIMIT 1
                )
                ORDER BY ID_MENSAJE DESC
                LIMIT 1;
            `;
            params = [idChatWeb, estadoMensaje, tipoMensaje, idChatWeb, estadoMensaje, tipoMensaje];
        } else {
            // Chat cerrado: solo tabla histórica
            query = `
                SELECT
                    msg_id AS ID_MENSAJE,
                    msg_fecha AS FECHA,
                    msg_fk_id_chat AS ID_CHAT,
                    msg_remitente AS REMITE,
                    msg_estado AS ESTADO,
                    msg_tipo AS TIPO,
                    msg_contenido AS CONTENIDO,
                    msg_enlaces AS ENLACES,
                    msg_lectura AS LECTURA,
                    msg_descripcion AS DESCRIPCION,
                    msg_registro AS REGISTRO,
                    msg_actualizacion AS ACTUALIZACION
                FROM tbl_mensaje
                WHERE msg_remitente = ?
                  AND msg_estado = ?
                  AND msg_tipo != ?
                ORDER BY msg_id DESC
                LIMIT 1;
            `;
            params = [idChatWeb, estadoMensaje, tipoMensaje];
        }

        const [rows] = await connMySQL.query(query, params);
        return rows[0] || null;
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.filtrarUltimoMensajeEnviado',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChatWeb, estadoMensaje, tipoMensaje }
        }, 'Error en v1/models/widget/mensaje.model.js → filtrarUltimoMensajeEnviado');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * CREAR MENSAJES INICIALES EN TRANSACCIÓN - GARANTIZA ORDEN 100%
// Crea ambos mensajes (saludo + formulario) en una sola transacción con delay explícito
// Esto garantiza atomicidad y orden secuencial incluso bajo alta concurrencia
const crearMensajesInicialesTransaccion = async (idChat, remitente, estadoGestion) => {
    try {
        // Preparar datos comunes
        const estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
        const enlaces = '-';
        const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
        const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
        const responsable = dataEstatica.configuracion.responsable;
        
        // Determinar tabla según estado del chat
        const tablaMensaje = determinarTablaMensaje(estadoGestion);
        
        // Preparar datos de los mensajes
        const tipoMensajeSaludo = dataEstatica.configuracion.tipoMensaje.texto;
        const contenidoSaludo = dataEstatica.mensajes.saludo;
        const descripcionSaludo = 'Se crea el mensaje de bienvenida.';
        
        const tipoMensajeFormulario = dataEstatica.configuracion.tipoMensaje.formulario;
        const contenidoFormulario = dataEstatica.mensajes.solicitarFormularioInicial;
        const descripcionFormulario = 'Se solicita el formulario inicial.';
        
        // Usar transacción para garantizar orden atómico y secuencial
        const resultados = await pool.withTransaction(async (connMySQL) => {
            // 1. Crear mensaje de saludo PRIMERO (garantiza ID menor)
            const querySaludo = `
                INSERT INTO ${tablaMensaje} (
                    msg_fk_id_chat, msg_remitente, msg_estado, msg_tipo, msg_contenido,
                    msg_enlaces, msg_lectura, msg_descripcion, msg_registro, msg_responsable
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            `;
            const [resultSaludo] = await connMySQL.query(querySaludo, [
                idChat, remitente, estadoMensaje, tipoMensajeSaludo, contenidoSaludo,
                enlaces, lectura, descripcionSaludo, estadoRegistro, responsable
            ]);
            
            if (!resultSaludo || !resultSaludo.insertId) {
                throw new Error('No se pudo crear el mensaje de bienvenida');
            }
            
            // 2. Delay explícito dentro de la transacción para garantizar timestamp diferente
            // 500ms es suficiente para que MySQL procese completamente el INSERT anterior
            await new Promise(resolve => setTimeout(resolve, 500));
            
            // 3. Crear mensaje de formulario SEGUNDO (garantiza ID mayor)
            const queryFormulario = `
                INSERT INTO ${tablaMensaje} (
                    msg_fk_id_chat, msg_remitente, msg_estado, msg_tipo, msg_contenido,
                    msg_enlaces, msg_lectura, msg_descripcion, msg_registro, msg_responsable
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            `;
            const [resultFormulario] = await connMySQL.query(queryFormulario, [
                idChat, remitente, estadoMensaje, tipoMensajeFormulario, contenidoFormulario,
                enlaces, lectura, descripcionFormulario, estadoRegistro, responsable
            ]);
            
            if (!resultFormulario || !resultFormulario.insertId) {
                throw new Error('No se pudo crear el mensaje de formulario inicial');
            }
            
            // Verificar que el orden es correcto (saludo debe tener ID menor)
            if (resultSaludo.insertId >= resultFormulario.insertId) {
                throw new Error(`Error de orden: saludo ID ${resultSaludo.insertId} >= formulario ID ${resultFormulario.insertId}`);
            }
            
            return {
                saludo: resultSaludo,
                formulario: resultFormulario
            };
        }, { context: 'mensaje.crearMensajesInicialesTransaccion' });
        
        // Emitir mensajes via Socket.IO después de la transacción (en orden correcto)
        // CRÍTICO: Delay largo para garantizar orden incluso bajo alta concurrencia
        try {
            // Emitir saludo primero
            const messageDataSaludo = {
                ID_MENSAJE: resultados.saludo.insertId,
                FECHA: new Date().toISOString(),
                ID_CHAT: idChat,
                REMITE: remitente,
                ESTADO: estadoMensaje,
                TIPO: tipoMensajeSaludo,
                CONTENIDO: contenidoSaludo,
                ENLACES: enlaces,
                LECTURA: lectura,
                DESCRIPCION: descripcionSaludo,
                REGISTRO: estadoRegistro,
                ACTUALIZACION: new Date().toISOString()
            };
            socketEmitter.emitNewMessage(remitente, messageDataSaludo);
            
            // Delay largo (500ms) antes de emitir el formulario para garantizar orden
            // Esto asegura que el saludo se procese completamente antes del formulario
            await new Promise(resolve => setTimeout(resolve, 500));
            
            // Emitir formulario segundo
            const messageDataFormulario = {
                ID_MENSAJE: resultados.formulario.insertId,
                FECHA: new Date().toISOString(),
                ID_CHAT: idChat,
                REMITE: remitente,
                ESTADO: estadoMensaje,
                TIPO: tipoMensajeFormulario,
                CONTENIDO: contenidoFormulario,
                ENLACES: enlaces,
                LECTURA: lectura,
                DESCRIPCION: descripcionFormulario,
                REGISTRO: estadoRegistro,
                ACTUALIZACION: new Date().toISOString()
            };
            socketEmitter.emitNewMessage(remitente, messageDataFormulario);
        } catch (emitError) {
            logger.warn({
                contexto: 'model',
                recurso: 'mensaje.crearMensajesInicialesTransaccion',
                errorMensaje: emitError.message,
                idChat,
                remitente
            }, 'Error emitiendo mensajes iniciales via Socket.IO (no crítico)');
        }
        
        logger.info({
            contexto: 'model',
            recurso: 'mensaje.crearMensajesInicialesTransaccion',
            idChat,
            remitente,
            saludoId: resultados.saludo.insertId,
            formularioId: resultados.formulario.insertId,
            ordenCorrecto: resultados.saludo.insertId < resultados.formulario.insertId
        }, 'Mensajes iniciales creados exitosamente en transacción - Orden garantizado');
        
        return resultados;
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.crearMensajesInicialesTransaccion',
            idChat,
            remitente,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error creando mensajes iniciales en transacción');
        throw error;
    }
};

// * CREAR SALUDO INICIAL DEL CHAT - DEPRECADO
// Mantenido para compatibilidad, pero se recomienda usar crearMensajesInicialesTransaccion
const crearSaludoInicial = async (idChat, remitente, estadoGestion) => {
    try {
        // Preparar datos comunes
        const estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
        const enlaces = '-';
        const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
        const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
        const responsable = dataEstatica.configuracion.responsable;
        
        // Determinar tabla según estado del chat
        const tablaMensaje = determinarTablaMensaje(estadoGestion);
        
        // Preparar datos del mensaje de saludo
        const tipoMensajeSaludo = dataEstatica.configuracion.tipoMensaje.texto;
        const contenidoSaludo = dataEstatica.mensajes.saludo;
        const descripcionSaludo = 'Se crea el mensaje de bienvenida.';
        
        // Crear mensaje de saludo de forma síncrona (garantiza que siempre se crea primero)
        const querySaludo = `
            INSERT INTO ${tablaMensaje} (
                msg_fk_id_chat, msg_remitente, msg_estado, msg_tipo, msg_contenido,
                msg_enlaces, msg_lectura, msg_descripcion, msg_registro, msg_responsable
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `;
        
        const connMySQL = await pool.getConnection();
        try {
            const [resultSaludo] = await connMySQL.query(querySaludo, [
                idChat, remitente, estadoMensaje, tipoMensajeSaludo, contenidoSaludo,
                enlaces, lectura, descripcionSaludo, estadoRegistro, responsable
            ]);
            
            if (!resultSaludo || !resultSaludo.insertId) {
                throw new Error('No se pudo crear el mensaje de bienvenida');
            }
            
            // Emitir mensaje de saludo via Socket.IO inmediatamente
            try {
                const messageDataSaludo = {
                    ID_MENSAJE: resultSaludo.insertId,
                    FECHA: new Date().toISOString(),
                    ID_CHAT: idChat,
                    REMITE: remitente,
                    ESTADO: estadoMensaje,
                    TIPO: tipoMensajeSaludo,
                    CONTENIDO: contenidoSaludo,
                    ENLACES: enlaces,
                    LECTURA: lectura,
                    DESCRIPCION: descripcionSaludo,
                    REGISTRO: estadoRegistro,
                    ACTUALIZACION: new Date().toISOString()
                };
                socketEmitter.emitNewMessage(remitente, messageDataSaludo);
            } catch (emitError) {
                logger.warn({
                    contexto: 'model',
                    recurso: 'mensaje.crearSaludoInicial',
                    errorMensaje: emitError.message,
                    idChat,
                    remitente
                }, 'Error emitiendo saludo via Socket.IO (no crítico)');
            }
            
            logger.info({
                contexto: 'model',
                recurso: 'mensaje.crearSaludoInicial',
                idChat,
                remitente,
                saludoId: resultSaludo.insertId
            }, 'Mensaje de saludo creado exitosamente');
            
            return resultSaludo;
        } finally {
            connMySQL.release();
        }
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.crearSaludoInicial',
            idChat,
            remitente,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error creando mensaje de saludo inicial');
        throw error;
    }
};

// * CREAR FORMULARIO INICIAL DEL CHAT - ASÍNCRONO
// Crea el mensaje de formulario después del saludo de forma asíncrona
// Garantiza que siempre se crea después del saludo (ID mayor, timestamp posterior)
const crearFormularioInicial = async (idChat, remitente, estadoGestion) => {
    try {
        // Preparar datos comunes
        const estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
        const enlaces = '-';
        const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
        const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
        const responsable = dataEstatica.configuracion.responsable;
        
        // Determinar tabla según estado del chat
        const tablaMensaje = determinarTablaMensaje(estadoGestion);
        
        // Preparar datos del mensaje de formulario
        const tipoMensajeFormulario = dataEstatica.configuracion.tipoMensaje.formulario;
        const contenidoFormulario = dataEstatica.mensajes.solicitarFormularioInicial;
        const descripcionFormulario = 'Se solicita el formulario inicial.';
        
        // Crear mensaje de formulario
        const queryFormulario = `
            INSERT INTO ${tablaMensaje} (
                msg_fk_id_chat, msg_remitente, msg_estado, msg_tipo, msg_contenido,
                msg_enlaces, msg_lectura, msg_descripcion, msg_registro, msg_responsable
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `;
        
        const connMySQL = await pool.getConnection();
        try {
            const [resultFormulario] = await connMySQL.query(queryFormulario, [
                idChat, remitente, estadoMensaje, tipoMensajeFormulario, contenidoFormulario,
                enlaces, lectura, descripcionFormulario, estadoRegistro, responsable
            ]);
            
            if (!resultFormulario || !resultFormulario.insertId) {
                throw new Error('No se pudo crear el mensaje de formulario inicial');
            }
            
            // Emitir mensaje de formulario via Socket.IO
            try {
                const messageDataFormulario = {
                    ID_MENSAJE: resultFormulario.insertId,
                    FECHA: new Date().toISOString(),
                    ID_CHAT: idChat,
                    REMITE: remitente,
                    ESTADO: estadoMensaje,
                    TIPO: tipoMensajeFormulario,
                    CONTENIDO: contenidoFormulario,
                    ENLACES: enlaces,
                    LECTURA: lectura,
                    DESCRIPCION: descripcionFormulario,
                    REGISTRO: estadoRegistro,
                    ACTUALIZACION: new Date().toISOString()
                };
                socketEmitter.emitNewMessage(remitente, messageDataFormulario);
            } catch (emitError) {
                logger.warn({
                    contexto: 'model',
                    recurso: 'mensaje.crearFormularioInicial',
                    errorMensaje: emitError.message,
                    idChat,
                    remitente
                }, 'Error emitiendo formulario via Socket.IO (no crítico)');
            }
            
            logger.info({
                contexto: 'model',
                recurso: 'mensaje.crearFormularioInicial',
                idChat,
                remitente,
                formularioId: resultFormulario.insertId
            }, 'Mensaje de formulario creado exitosamente');
            
            return resultFormulario;
        } finally {
            connMySQL.release();
        }
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.crearFormularioInicial',
            idChat,
            remitente,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error creando mensaje de formulario inicial');
        throw error;
    }
};

// * CREAR MENSAJES INICIALES DEL CHAT (Saludo + Formulario) - DEPRECADO
// Mantenido para compatibilidad, pero se recomienda usar crearSaludoInicial + crearFormularioInicial
// @deprecated Usar crearSaludoInicial y crearFormularioInicial por separado para mejor control
const crearMensajesInicialesChat = async (idChat, remitente, estadoGestion) => {
    try {
        // Crear saludo primero (síncrono)
        const resultSaludo = await crearSaludoInicial(idChat, remitente, estadoGestion);
        
        // Crear formulario después con delay asíncrono (garantiza orden)
        // Usar setImmediate + Promise delay para mejor control del event loop
        setImmediate(async () => {
            try {
                // Delay de 200ms para garantizar timestamp diferente en MySQL
                await new Promise(resolve => setTimeout(resolve, 200));
                await crearFormularioInicial(idChat, remitente, estadoGestion);
            } catch (error) {
                logger.error({
                    contexto: 'model',
                    recurso: 'mensaje.crearMensajesInicialesChat.async',
                    idChat,
                    remitente,
                    errorMensaje: error.message
                }, 'Error creando formulario inicial de forma asíncrona');
            }
        });
        
        return {
            saludo: resultSaludo,
            formulario: null // Se crea de forma asíncrona
        };
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'mensaje.crearMensajesInicialesChat',
            idChat,
            remitente,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error creando mensajes iniciales del chat');
        throw error;
    }
};

// ! EXPORTACIONES
module.exports = {
    crear,
    crearSoulChat,
    crearMensajesInicialesTransaccion, // NUEVO: Garantiza orden 100% con transacción
    crearSaludoInicial, // @deprecated - Usar crearMensajesInicialesTransaccion
    crearFormularioInicial, // @deprecated - Usar crearMensajesInicialesTransaccion
    crearMensajesInicialesChat, // @deprecated - Usar crearMensajesInicialesTransaccion
    listarNoLeido,
    leer,
    listarConversacion,
    filtrarUltimoMensaje,
    filtrarUltimoMensajeEnviado,
    existeMensajeReciente,
    migrarMensajesActivosAHistoricos,
};