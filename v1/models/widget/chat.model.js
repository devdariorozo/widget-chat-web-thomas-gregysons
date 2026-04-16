// ! ================================================================================================================================================
// !                                                      MODELOS PARA CHAT
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (24 de Enero de 2025)
// @lastModified Ramón Dario Rozo Torres (24 de Enero de 2025)
// @version 1.0.0
// v1/models/widget/chat.model.js

// ! REQUIRES
const pool = require('../../config/database.js');
const path = require('path');
require('dotenv').config({ path: './../../.env' });
const logger = require('../../logger');
const mensajeModel = require('./mensaje.model.js');

// ! MODELOS
// * HELPER: Determinar qué tabla usar según el estado de gestión del chat
// Retorna: 'tbl_chat_activo' si el estado es 'Abierto', 'tbl_chat' si está cerrado
const determinarTablaChat = (estadoGestion) => {
    // Según dataEstatica, 'Abierto' = chat activo, 'Cerrado' = chat cerrado
    if (estadoGestion === 'Abierto') {
        return 'tbl_chat_activo';
    } else if (estadoGestion === 'Cerrado') {
        return 'tbl_chat';
    }
    // Si no sabemos el estado, usar tabla histórica por defecto (más seguro)
    return 'tbl_chat';
};

// * HELPER: Obtener estado de gestión del chat por remitente
const obtenerEstadoGestionChatPorRemitente = async (remitente) => {
    let connMySQL;
    try {
        connMySQL = await pool.getConnection();
        
        // Buscar primero en tabla activa
        let query = `
            SELECT cht_gestion AS GESTION, cht_id AS ID_CHAT
            FROM tbl_chat_activo
            WHERE cht_remitente = ?
            LIMIT 1;
        `;
        let [rows] = await connMySQL.query(query, [remitente]);
        
        // Si no está en activa, buscar en histórica
        if (!rows || rows.length === 0) {
            query = `
                SELECT cht_gestion AS GESTION, cht_id AS ID_CHAT
                FROM tbl_chat
                WHERE cht_remitente = ?
                LIMIT 1;
            `;
            [rows] = await connMySQL.query(query, [remitente]);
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
            recurso: 'chat.obtenerEstadoGestionChatPorRemitente',
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { remitente }
        }, 'Error obteniendo estado de gestión del chat por remitente');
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
        
        // Buscar primero en tabla activa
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
            recurso: 'chat.obtenerEstadoGestionChatPorId',
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat }
        }, 'Error obteniendo estado de gestión del chat por ID');
        return { gestion: null, remitente: null };
    } finally {
        if (connMySQL) connMySQL.release();
    }
};
// * CREAR
// IMPORTANTE: Para garantizar compatibilidad con SoulChat y evitar conflictos de IDs:
// 1. Si el chat está Abierto: Crear primero en tbl_chat (tabla definitiva) para obtener ID definitivo
// 2. Luego crear en tbl_chat_activo forzando el mismo ID
// 3. Esto asegura que el ID que se pasa a SoulChat es el mismo que quedará en tbl_chat al cerrar
// 4. Si el chat está Cerrado: Crear directamente en tbl_chat
const crear = async (tipoGestion, remitente, estadoChat, estadoGestion, arbol, controlApi, controlPeticiones, resultadoApi, descripcion, estadoRegistro, responsable) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();
        
        // OPTIMIZACIÓN: Usar transacción con nivel de aislamiento READ COMMITTED
        // para reducir bloqueos innecesarios en alta concurrencia
        await connMySQL.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await connMySQL.beginTransaction();

        try {
            let idChatDefinitivo = null;
            let tablaUsada = null;
            
            if (estadoGestion === 'Abierto') {
                // PASO 1: Crear primero en tbl_chat (tabla definitiva) para obtener ID definitivo
                // OPTIMIZACIÓN: Query simplificada sin SET para mejor rendimiento
                const queryCrearDefinitivo = `
                    INSERT INTO tbl_chat (
                        cht_tipo, cht_remitente, cht_estado, cht_gestion, cht_arbol,
                        cht_control_api, cht_control_peticiones, cht_resultado_api,
                        cht_descripcion, cht_registro, cht_responsable
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `;
                
                const [resultDefinitivo] = await connMySQL.query(queryCrearDefinitivo, [
                    tipoGestion, remitente, estadoChat, estadoGestion, arbol, 
                    controlApi, controlPeticiones, resultadoApi, descripcion, 
                    estadoRegistro, responsable
                ]);
                
                idChatDefinitivo = resultDefinitivo.insertId;
                
                // PASO 2: Crear en tbl_chat_activo forzando el mismo ID
                // OPTIMIZACIÓN: Query optimizada con valores directos
                const queryCrearActivo = `
                    INSERT INTO tbl_chat_activo (
                        cht_id, cht_tipo, cht_remitente, cht_estado, cht_gestion,
                        cht_arbol, cht_control_api, cht_control_peticiones,
                        cht_resultado_api, cht_descripcion, cht_registro, cht_responsable
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `;
                
                await connMySQL.query(queryCrearActivo, [
                    idChatDefinitivo,  // FORZAR EL MISMO ID
                    tipoGestion, remitente, estadoChat, estadoGestion, arbol,
                    controlApi, controlPeticiones, resultadoApi, descripcion,
                    estadoRegistro, responsable
                ]);
                
                tablaUsada = 'tbl_chat_activo';
                
                // Confirmar transacción rápidamente
                await connMySQL.commit();
                
                // Retornar formato compatible con código existente (result[0].insertId)
                // El controlador espera: result[0].insertId
                // Formato: [{insertId: ..., affectedRows: ...}]
                return [{
                    insertId: idChatDefinitivo,
                    affectedRows: 1
                }];
                
            } else {
                // Si el chat está Cerrado, crear directamente en tbl_chat
                // OPTIMIZACIÓN: Query simplificada sin SET para mejor rendimiento
                const queryCrearDefinitivo = `
                    INSERT INTO tbl_chat (
                        cht_tipo, cht_remitente, cht_estado, cht_gestion, cht_arbol,
                        cht_control_api, cht_control_peticiones, cht_resultado_api,
                        cht_descripcion, cht_registro, cht_responsable
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                `;
                
                const [resultDefinitivo] = await connMySQL.query(queryCrearDefinitivo, [
                    tipoGestion, remitente, estadoChat, estadoGestion, arbol,
                    controlApi, controlPeticiones, resultadoApi, descripcion,
                    estadoRegistro, responsable
                ]);
                
                idChatDefinitivo = resultDefinitivo.insertId;
                tablaUsada = 'tbl_chat';
                
                // Confirmar transacción rápidamente
                await connMySQL.commit();
                
                // Retornar formato compatible con código existente (result[0].insertId)
                // El controlador espera: result[0].insertId
                // Formato: [{insertId: ..., affectedRows: ...}]
                return [{
                    insertId: idChatDefinitivo,
                    affectedRows: 1
                }];
            }
            
        } catch (error) {
            // Rollback inmediato en caso de error
            if (connMySQL) {
                try {
                    await connMySQL.rollback();
                } catch (rollbackError) {
                    // Ignorar errores de rollback
                }
            }
            throw error;
        }
    } catch (error) {
        // Manejo mejorado de errores específicos
        let errorCode = 500;
        let errorMessage = error.message;
        
        // Detectar errores de timeout o conexión (DB/infra no disponible)
        // Nota: cuando MySQL está caído suele ser ECONNREFUSED/ETIMEDOUT/EHOSTUNREACH/ENETUNREACH (no necesariamente códigos MySQL).
        if (
            error.code === 'ER_LOCK_WAIT_TIMEOUT' ||
            error.code === 'PROTOCOL_CONNECTION_LOST' ||
            error.code === 'ECONNRESET' ||
            error.code === 'ECONNREFUSED' ||
            error.code === 'ETIMEDOUT' ||
            error.code === 'EHOSTUNREACH' ||
            error.code === 'ENETUNREACH'
        ) {
            errorCode = 503; // Service Unavailable
            errorMessage = 'Servicio temporalmente no disponible, por favor intenta de nuevo';
        } else if (error.code === 'ER_DUP_ENTRY') {
            errorCode = 409; // Conflict
            errorMessage = 'El chat ya existe en el sistema';
        }
        
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.crear',
            codigoRespuesta: errorCode,
            errorMensaje: errorMessage,
            errorCode: error.code,
            errorStack: error.stack,
            parametros: { tipoGestion, remitente, estadoChat, estadoGestion, arbol }
        }, 'Error en v1/models/widget/chat.model.js → crear');
        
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

// * DUPLICADO
// OPTIMIZACIÓN: Query optimizada con índice en cht_remitente + cht_gestion + cht_registro
// Usar FOR UPDATE SKIP LOCKED para evitar bloqueos innecesarios en alta concurrencia
const verificarDuplicado = async (remitente, estadoGestion, estadoRegistro) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Determinar tabla según estado de gestión
        const tablaChat = determinarTablaChat(estadoGestion);
        
        // OPTIMIZACIÓN: Query optimizada con SKIP LOCKED para evitar bloqueos
        // En alta concurrencia, si otra transacción está creando el mismo chat,
        // esta query no esperará, simplemente retornará vacío (evita deadlocks)
        let query = `
            SELECT
                cht_id AS ID_CHAT,
                cht_remitente AS REMITENTE
            FROM
                ${tablaChat}
            WHERE
                cht_remitente = ? 
            AND 
                cht_gestion = ?
            AND 
                cht_registro = ?
            LIMIT 1
            FOR UPDATE SKIP LOCKED;
        `;
        
        let [rows] = await connMySQL.query(query, [remitente, estadoGestion, estadoRegistro]);

        // todo: Retornar respuesta
        return rows || [];
    } catch (error) {
        // Si es error de lock, retornar vacío en lugar de fallar
        if (error.code === 'ER_LOCK_WAIT_TIMEOUT' || error.code === 'ER_LOCK_DEADLOCK') {
            logger.warn({
                contexto: 'model',
                recurso: 'chat.verificarDuplicado',
                codigoRespuesta: 200,
                errorMensaje: error.message,
                parametros: { remitente, estadoGestion, estadoRegistro }
            }, 'Lock timeout en verificarDuplicado, retornando vacío');
            return [];
        }
        
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.verificarDuplicado',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { remitente, estadoGestion, estadoRegistro }
        }, 'Error en v1/models/widget/chat.model.js → verificarDuplicado');
        return [];
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * FILTRAR
const filtrar = async (idChatWeb) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Buscar primero en tabla activa (más común y rápida)
        let query = `
            SELECT
                cht_id AS ID_CHAT,
                cht_fecha AS FECHA_REGISTRO,
                cht_tipo AS TIPO,
                cht_remitente AS REMITENTE,
                cht_estado AS ESTADO,
                cht_gestion AS GESTION,
                cht_arbol AS ARBOL,
                cht_control_api AS CONTROL_API,
                cht_control_peticiones AS CONTROL_PETICIONES,
                cht_resultado_api AS RESULTADO_API,
                cht_nombres AS NOMBRES, 
                cht_apellidos AS APELLIDOS,
                cht_numero_cedula AS NUMERO_CEDULA,
                cht_pais_residencia AS PAIS_RESIDENCIA,
                cht_ciudad_residencia AS CIUDAD_RESIDENCIA,
                cht_indicativo_pais AS INDICATIVO_PAIS,
                cht_numero_celular AS NUMERO_CELULAR,
                cht_correo_electronico AS CORREO_ELECTRONICO,
                cht_autorizacion_datos_personales AS AUTORIZACION_DATOS_PERSONALES,
                cht_adjuntos AS ADJUNTOS,
                cht_ruta_adjuntos AS RUTA_ADJUNTOS,
                cht_descripcion AS DESCRIPCION,
                cht_registro AS REGISTRO,
                cht_actualizacion AS FECHA_ACTUALIZACION,
                cht_responsable AS RESPONSABLE
            FROM
                tbl_chat_activo
            WHERE
                cht_remitente = ?;
        `;
        
        let [rows] = await connMySQL.query(query, [idChatWeb]);
        
        // Si no se encontró en tabla activa, buscar en histórica
        if (!rows || rows.length === 0) {
            query = `
                SELECT
                    cht_id AS ID_CHAT,
                    cht_fecha AS FECHA_REGISTRO,
                    cht_tipo AS TIPO,
                    cht_remitente AS REMITENTE,
                    cht_estado AS ESTADO,
                    cht_gestion AS GESTION,
                    cht_arbol AS ARBOL,
                    cht_control_api AS CONTROL_API,
                    cht_control_peticiones AS CONTROL_PETICIONES,
                    cht_resultado_api AS RESULTADO_API,
                    cht_nombres AS NOMBRES, 
                    cht_apellidos AS APELLIDOS,
                    cht_numero_cedula AS NUMERO_CEDULA,
                    cht_pais_residencia AS PAIS_RESIDENCIA,
                    cht_ciudad_residencia AS CIUDAD_RESIDENCIA,
                    cht_indicativo_pais AS INDICATIVO_PAIS,
                    cht_numero_celular AS NUMERO_CELULAR,
                    cht_correo_electronico AS CORREO_ELECTRONICO,
                    cht_autorizacion_datos_personales AS AUTORIZACION_DATOS_PERSONALES,
                    cht_adjuntos AS ADJUNTOS,
                    cht_ruta_adjuntos AS RUTA_ADJUNTOS,
                    cht_descripcion AS DESCRIPCION,
                    cht_registro AS REGISTRO,
                    cht_actualizacion AS FECHA_ACTUALIZACION,
                    cht_responsable AS RESPONSABLE
                FROM
                    tbl_chat
                WHERE
                    cht_remitente = ?;
            `;
            [rows] = await connMySQL.query(query, [idChatWeb]);
        }

        // todo: Retornar respuesta
        return rows || [];
    } catch (error) {
        // Manejo mejorado de errores específicos (DB/infra no disponible)
        let errorCode = 500;
        let errorMessage = error.message;

        const msg = (error && error.message ? String(error.message) : '').toLowerCase();
        const esProblemaInfra =
            error.code === 'ER_LOCK_WAIT_TIMEOUT' ||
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
            recurso: 'chat.filtrar',
            codigoRespuesta: errorCode,
            errorMensaje: errorMessage,
            errorCode: error.code,
            errorStack: error.stack,
            parametros: { idChatWeb }
        }, 'Error en v1/models/widget/chat.model.js → filtrar');

        const enhancedError = new Error(errorMessage);
        enhancedError.code = error.code;
        enhancedError.statusCode = errorCode;
        throw enhancedError;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * FORMULARIO INICIAL
const formularioInicial = async (idChatWeb, pasoArbol, nombres, apellidos, numeroCedula, paisResidencia, ciudadResidencia, indicativoPais, numeroCelular, correoElectronico, autorizacionDatosPersonales, descripcion) => {
    let connMySQL;
    try {
        // Obtener estado del chat para determinar en qué tabla actualizar
        const estadoChat = await obtenerEstadoGestionChatPorRemitente(idChatWeb);
        
        // IMPORTANTE: Si el chat está Abierto, actualizar SOLO en tbl_chat_activo
        // No actualizar en tbl_chat hasta que se cierre el chat
        const tablaChat = estadoChat.gestion === 'Abierto' ? 'tbl_chat_activo' : 'tbl_chat';
        
        logger.info({
            contexto: 'model',
            recurso: 'chat.formularioInicial',
            idChatWeb,
            gestion: estadoChat.gestion,
            tablaUsada: tablaChat
        }, `Actualizando formulario inicial en ${tablaChat} (gestión: ${estadoChat.gestion})`);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();
        
        // todo: Sentencia SQL - Actualizar en la tabla correspondiente
        const query = `
            UPDATE
                ${tablaChat}
            SET
                cht_arbol = ?,
                cht_nombres = ?,
                cht_apellidos = ?,
                cht_numero_cedula = ?,
                cht_pais_residencia = ?,
                cht_ciudad_residencia = ?,
                cht_indicativo_pais = ?,
                cht_numero_celular = ?,
                cht_correo_electronico = ?,
                cht_autorizacion_datos_personales = ?,
                cht_descripcion = ?
            WHERE
                cht_remitente = ?;
        `;

        // todo: Ejecutar la sentencia y retornar respuesta
        const result = await connMySQL.query(query, [pasoArbol, nombres, apellidos, numeroCedula, paisResidencia, ciudadResidencia, indicativoPais, numeroCelular, correoElectronico, autorizacionDatosPersonales, descripcion, idChatWeb]);

        // todo: Obtener el id del chat desde la tabla correspondiente
        const queryIdChat = `
            SELECT
                cht_id AS ID_CHAT
            FROM
                ${tablaChat}
            WHERE
                cht_remitente = ?;
        `;
        const [rows] = await connMySQL.query(queryIdChat, [idChatWeb]);
        return rows || [];
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.formularioInicial',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChatWeb, pasoArbol }
        }, 'Error en v1/models/widget/chat.model.js → formularioInicial');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * FILTRAR ENLACES
const filtrarEnlaces = async (idChat) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Buscar primero en tabla activa
        let query = 'SELECT cht_ruta_adjuntos AS RUTA_ADJUNTOS FROM tbl_chat_activo WHERE cht_id = ?';
        let [rows] = await connMySQL.query(query, [idChat]);
        
        // Si no se encontró, buscar en histórica
        if (!rows || rows.length === 0) {
            query = 'SELECT cht_ruta_adjuntos AS RUTA_ADJUNTOS FROM tbl_chat WHERE cht_id = ?';
            [rows] = await connMySQL.query(query, [idChat]);
        }
        
        return rows && rows.length > 0 ? rows[0] : null;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.filtrarEnlaces',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat }
        }, 'Error en v1/models/widget/chat.model.js → filtrarEnlaces');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * ERROR
const error = async (descripcion, idChat) => {
    let connMySQL;
    try {
        // Obtener estado del chat para determinar en qué tabla actualizar
        const estadoChat = await obtenerEstadoGestionChatPorId(idChat);
        
        // IMPORTANTE: Si el chat está Abierto, actualizar SOLO en tbl_chat_activo
        // No actualizar en tbl_chat hasta que se cierre el chat
        const tablaChat = estadoChat.gestion === 'Abierto' ? 'tbl_chat_activo' : 'tbl_chat';
        
        logger.info({
            contexto: 'model',
            recurso: 'chat.error',
            idChat,
            gestion: estadoChat.gestion,
            tablaUsada: tablaChat
        }, `Actualizando error en ${tablaChat} (gestión: ${estadoChat.gestion})`);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL - Actualizar en la tabla correspondiente
        const query = `
            UPDATE
                ${tablaChat}
            SET
                cht_descripcion = ?
            WHERE
                cht_id = ?;
        `;

        // todo: Ejecutar la sentencia y retornar respuesta
        const result = await connMySQL.query(query, [descripcion, idChat]);
        // todo: Si se modifico el registro
        if (result[0].affectedRows > 0) {
            // todo: Retornar el id del registro
            const queryId = `
                SELECT
                    cht_id AS ID_CHAT
                FROM
                    ${tablaChat}
                WHERE
                    cht_id = ?;
            `;
            const [rows] = await connMySQL.query(queryId, [idChat]);
            return rows || [];
        }
        return [];
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.error',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { descripcion, idChat }
        }, 'Error en v1/models/widget/chat.model.js → error');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * OPCIONES CONTROL API
const opcionesControlApi = async () => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL
        const query = `SELECT DISTINCT cht_control_api AS OPCION_CONTROL_API FROM tbl_chat`;
        const [rows] = await connMySQL.query(query);
        return rows;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.opcionesControlApi',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack
        }, 'Error en v1/models/widget/chat.model.js → opcionesControlApi');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * MONITOR
const monitor = async (fechaInicial, fechaFinal, opcionControlApi, numeroLimite, numeroDesplazamiento) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL
        let query = `
            SELECT
                cht_id AS ID_CHAT,
                cht_fecha AS FECHA_REGISTRO,
                cht_tipo AS TIPO,
                cht_remitente AS REMITENTE,
                cht_estado AS ESTADO,
                cht_gestion AS GESTION,
                cht_arbol AS ARBOL,
                cht_control_api AS CONTROL_API,
                cht_control_peticiones AS CONTROL_PETICIONES,
                cht_resultado_api AS RESULTADO_API,
                cht_nombres AS NOMBRES,
                cht_apellidos AS APELLIDOS,
                cht_numero_cedula AS NUMERO_CEDULA,
                cht_pais_residencia AS PAIS_RESIDENCIA,
                cht_ciudad_residencia AS CIUDAD_RESIDENCIA,
                cht_indicativo_pais AS INDICATIVO_PAIS,
                cht_numero_celular AS NUMERO_CELULAR,
                cht_correo_electronico AS CORREO_ELECTRONICO,
                cht_autorizacion_datos_personales AS AUTORIZACION_DATOS_PERSONALES,
                cht_adjuntos AS ADJUNTOS,
                cht_ruta_adjuntos AS RUTA_ADJUNTOS,
                cht_descripcion AS DESCRIPCION,
                cht_registro AS REGISTRO,
                cht_actualizacion AS FECHA_ACTUALIZACION,
                cht_responsable AS RESPONSABLE
            FROM
                tbl_chat
            WHERE
                1=1
        `;

        // todo: Arreglo para los parámetros de la sentencia
        let params = [];
        
        // todo: Agregar filtro de fechas
        if (fechaInicial !== "-" && fechaFinal !== "-" && !isNaN(new Date(fechaInicial)) && !isNaN(new Date(fechaFinal))) {
            query += ` AND cht_fecha BETWEEN ? AND ?`;
            params.push(fechaInicial, fechaFinal);
        }

        // todo: Agregar filtro de control api
        if (opcionControlApi !== "*") {
            query += ` AND cht_control_api = ?`;
            params.push(opcionControlApi);
        }

        // todo: Agregar limitación y paginación
        query += ` ORDER BY cht_id DESC LIMIT ? OFFSET ?`;
        params.push(Number(numeroLimite), Number(numeroDesplazamiento));

        // todo: Ejecutar la sentencia con los parámetros proporcionados
        const [rows] = await connMySQL.query(query, params);
        
        // todo: Sentencia para contar el total de registros
        let countQuery = `
            SELECT COUNT(*) AS totalCount
            FROM tbl_chat
            WHERE 1=1
        `;

        // todo: Arreglo para los parámetros de la sentencia
        let countParams = [];

        // todo: Agregar filtros a la sentencia de conteo
        if (fechaInicial !== "-" && fechaFinal !== "-" && !isNaN(new Date(fechaInicial)) && !isNaN(new Date(fechaFinal))) {
            countQuery += ` AND cht_fecha BETWEEN ? AND ?`;
            countParams.push(fechaInicial, fechaFinal);
        }

        // todo: Agregar filtro de control api
        if (opcionControlApi !== "*") {
            countQuery += ` AND cht_control_api = ?`;
            countParams.push(opcionControlApi);
        }

        // todo: Ejecutar la sentencia de conteo
        const [countRows] = await connMySQL.query(countQuery, countParams);
        const totalCount = countRows[0].totalCount;

        // todo: Retornar respuesta
        return {
            totalCount,
            filteredCount: totalCount,
            data: rows
        };
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.monitor',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { fechaInicial, fechaFinal, opcionControlApi, numeroLimite, numeroDesplazamiento }
        }, 'Error en v1/models/widget/chat.model.js → monitor');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * LISTAR ARCHIVOS ADJUNTOS
const listarArchivosAdjuntos = async (idChat) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Buscar primero en tabla activa
        let query = `
            SELECT SQL_NO_CACHE
                cht_adjuntos AS ADJUNTOS,
                cht_ruta_adjuntos AS RUTAS
            FROM
                tbl_chat_activo
            WHERE
                cht_id = ?;
        `;
        let [rows] = await connMySQL.query(query, [idChat]);
        
        // Si no se encontró, buscar en histórica
        if (!rows || rows.length === 0) {
            query = `
                SELECT SQL_NO_CACHE
                    cht_adjuntos AS ADJUNTOS,
                    cht_ruta_adjuntos AS RUTAS
                FROM
                    tbl_chat
                WHERE
                    cht_id = ?;
            `;
            [rows] = await connMySQL.query(query, [idChat]);
        }
        
        return rows && rows.length > 0 ? rows[0] : null;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.listarArchivosAdjuntos',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat }
        }, 'Error en v1/models/widget/chat.model.js → listarArchivosAdjuntos');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * ACTUALIZAR
const actualizar = async (idChat, pasoArbol, chatData) => {
    let connMySQL;
    try {
        // Obtener estado del chat para determinar en qué tabla actualizar
        const estadoChat = await obtenerEstadoGestionChatPorId(idChat);
        
        // IMPORTANTE: Si el chat está Abierto, actualizar SOLO en tbl_chat_activo
        // No actualizar en tbl_chat hasta que se cierre el chat
        const tablaChat = estadoChat.gestion === 'Abierto' ? 'tbl_chat_activo' : 'tbl_chat';
        
        logger.info({
            contexto: 'model',
            recurso: 'chat.actualizar',
            idChat,
            gestion: estadoChat.gestion,
            tablaUsada: tablaChat
        }, `Actualizando chat ${idChat} en ${tablaChat} (gestión: ${estadoChat.gestion})`);
        
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL - Actualizar en la tabla correspondiente
        const query = `
            UPDATE
                ${tablaChat}
            SET
                cht_arbol = ?,
                cht_control_api = ?,
                cht_control_peticiones = ?,
                cht_resultado_api = ?,
                cht_nombres = ?,
                cht_apellidos = ?,
                cht_numero_cedula = ?,
                cht_pais_residencia = ?,
                cht_ciudad_residencia = ?,
                cht_indicativo_pais = ?,
                cht_numero_celular = ?,
                cht_correo_electronico = ?,
                cht_autorizacion_datos_personales = ?,
                cht_adjuntos = ?,
                cht_ruta_adjuntos = ?,
                cht_descripcion = ?,
                cht_registro = ?,
                cht_responsable = ?
            WHERE
                cht_id = ?;
        `;

        // todo: Parametros de la sentencia
        const params = [
            pasoArbol,
            chatData.controlApi,
            chatData.controlPeticiones,
            typeof chatData.resultadoApi === 'object' ? JSON.stringify(chatData.resultadoApi) : chatData.resultadoApi,
            chatData.nombres,
            chatData.apellidos,
            chatData.numeroCedula,
            chatData.paisResidencia,
            chatData.ciudadResidencia,
            chatData.indicativoPais,
            chatData.numeroCelular,
            chatData.correoElectronico,
            chatData.autorizacionDatosPersonales,
            chatData.adjuntos,
            chatData.rutaAdjuntos,
            chatData.descripcion,
            chatData.estadoRegistro,
            chatData.responsable,
            idChat
        ];

        // todo: Ejecutar la sentencia
        const [rows] = await connMySQL.query(query, params);
        return rows && rows.length > 0 ? rows[0] : null;
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.actualizar',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat, pasoArbol }
        }, 'Error en v1/models/widget/chat.model.js → actualizar');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * CERRAR
const cerrar = async (remitente, estadoChat, estadoGestion, arbol, controlApi, descripcion, estadoRegistro, responsable) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Primero obtener el ID_CHAT y estado desde tabla activa o histórica
        let queryObtenerId = `
            SELECT cht_id AS ID_CHAT, cht_gestion AS GESTION
            FROM tbl_chat_activo
            WHERE cht_remitente = ?
            LIMIT 1;
        `;
        let [chatRows] = await connMySQL.query(queryObtenerId, [remitente]);
        
        // Si no está en activa, buscar en histórica
        if (!chatRows || chatRows.length === 0) {
            queryObtenerId = `
                SELECT cht_id AS ID_CHAT, cht_gestion AS GESTION
                FROM tbl_chat
                WHERE cht_remitente = ?
                LIMIT 1;
            `;
            [chatRows] = await connMySQL.query(queryObtenerId, [remitente]);
        }
        
        if (chatRows && chatRows.length > 0 && chatRows[0].ID_CHAT) {
            const idChat = chatRows[0].ID_CHAT;
            const gestionActual = chatRows[0].GESTION;
            
            // Generar descripción desde los mensajes antes de cerrar
            // OPTIMIZACIÓN: No generar descripción desde mensajes si es cierre manual por usuario
            // para evitar incluir contenido HTML del formulario u otros mensajes del sistema
            let descripcionFinal = descripcion;
            const esCierreManualUsuario = descripcion && descripcion.includes('Se cierra el chat directamente por parte del usuario');
            
            if (gestionActual === 'Abierto' && estadoGestion === 'Cerrado' && !esCierreManualUsuario) {
                try {
                    descripcionFinal = await generarDescripcionDesdeMensajes(idChat, remitente, descripcion);
                    logger.info({
                        contexto: 'model',
                        recurso: 'chat.cerrar',
                        idChat,
                        remitente,
                        descripcionGenerada: descripcionFinal
                    }, `Descripción generada desde mensajes para chat ${idChat}`);
                } catch (errorDesc) {
                    logger.warn({
                        contexto: 'model',
                        recurso: 'chat.cerrar',
                        idChat,
                        remitente,
                        error: errorDesc.message
                    }, 'Error al generar descripción desde mensajes, usando descripción base');
                    // Continuar con la descripción base si hay error
                }
            }
            
            // Si el chat está actualmente abierto y vamos a cerrarlo, migrar primero
            if (gestionActual === 'Abierto' && estadoGestion === 'Cerrado') {
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrar',
                    idChat,
                    remitente,
                    gestionActual,
                    estadoGestion
                }, `Iniciando migración: chat y mensajes activos a históricos antes de cerrar chat ${idChat}`);
                
                // PASO 1: Primero actualizar tbl_chat_activo cambiando cht_gestion a "Cerrado"
                // Esto asegura que cuando migremos, el chat tenga el estado correcto
                const queryActualizarActivo = `
                    UPDATE tbl_chat_activo
                    SET
                        cht_estado = ?,
                        cht_gestion = ?,
                        cht_arbol = ?,
                        cht_control_api = ?,
                        cht_descripcion = ?,
                        cht_registro = ?,
                        cht_responsable = ?,
                        cht_actualizacion = NOW()
                    WHERE cht_id = ?;
                `;
                await connMySQL.query(queryActualizarActivo, [
                    estadoChat, estadoGestion, arbol, controlApi, descripcionFinal, estadoRegistro, responsable, idChat
                ]);
                
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrar',
                    idChat,
                    remitente
                }, `Chat ${idChat} actualizado en tbl_chat_activo con cht_gestion = 'Cerrado' antes de migrar`);
                
                // PASO 2: Ahora migrar el chat de tbl_chat_activo a tbl_chat
                // Luego migrar los mensajes que referencian ese cht_id
                // 1. Migrar chat activo a histórico (PRIMERO)
                const migracionChat = await migrarChatActivoAHistorico(idChat);
                if (!migracionChat.success || !migracionChat.chatMigrado) {
                    logger.error({
                        contexto: 'model',
                        recurso: 'chat.cerrar',
                        idChat,
                        remitente,
                        error: migracionChat.message,
                        chatMigrado: migracionChat.chatMigrado
                    }, 'ERROR CRÍTICO: No se pudo migrar el chat activo a histórico. No se pueden migrar mensajes sin chat.');
                    // Si el chat no se migró, no continuar con los mensajes
                } else {
                    logger.info({
                        contexto: 'model',
                        recurso: 'chat.cerrar',
                        idChat,
                        remitente,
                        chatMigrado: migracionChat.chatMigrado,
                        chatIdVerificado: migracionChat.chatIdVerificado,
                        mensaje: migracionChat.message
                    }, `Migración de chat completada: chat migrado=${migracionChat.chatMigrado}, ID verificado=${migracionChat.chatIdVerificado}`);
                    
                    // 2. Migrar mensajes activos a históricos (DESPUÉS del chat)
                    // IMPORTANTE: Pasar el ID antiguo del chat activo (idChat) y el nuevo ID generado (migracionChat.nuevoIdChat)
                    // Los mensajes actualizarán msg_fk_id_chat al nuevoIdChat generado por AUTO_INCREMENT
                    const migracionMensajes = await mensajeModel.migrarMensajesActivosAHistoricos(idChat, migracionChat.nuevoIdChat);
                    if (!migracionMensajes.success) {
                        logger.warn({
                            contexto: 'model',
                            recurso: 'chat.cerrar',
                            idChatActivo: idChat,
                            nuevoIdChat: migracionChat.nuevoIdChat,
                            remitente,
                            error: migracionMensajes.message,
                            mensajesMigrados: migracionMensajes.mensajesMigrados
                        }, 'Advertencia: No se pudieron migrar todos los mensajes, pero el chat ya está migrado');
                    } else {
                        logger.info({
                            contexto: 'model',
                            recurso: 'chat.cerrar',
                            idChatActivo: idChat,
                            nuevoIdChat: migracionChat.nuevoIdChat,
                            remitente,
                            mensajesMigrados: migracionMensajes.mensajesMigrados
                        }, `Migración de mensajes completada: ${migracionMensajes.mensajesMigrados} mensajes migrados con msg_fk_id_chat=${migracionChat.nuevoIdChat} (nuevo ID)`);
                    }
                }
            } else {
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrar',
                    idChat,
                    remitente,
                    gestionActual,
                    estadoGestion
                }, 'No se requiere migración: chat no está abierto o no se está cerrando');
            }
        }

        // IMPORTANTE: No hacer UPDATE adicional a tbl_chat aquí
        // La migración (migrarChatActivoAHistorico) ya actualiza tbl_chat con todos los datos de tbl_chat_activo
        // Solo necesitamos retornar el ID del chat desde tbl_chat (ya migrado) o tbl_chat_activo (si aún está abierto)
        let queryIdChat;
        if (estadoGestion === 'Cerrado') {
            // Chat cerrado: buscar en tbl_chat (ya migrado)
            queryIdChat = `
                SELECT
                    cht_id AS ID_CHAT,
                    cht_gestion AS GESTION
                FROM
                    tbl_chat
                WHERE
                    cht_remitente = ?;
            `;
        } else {
            // Chat aún abierto: buscar en tbl_chat_activo
            queryIdChat = `
                SELECT
                    cht_id AS ID_CHAT,
                    cht_gestion AS GESTION
                FROM
                    tbl_chat_activo
                WHERE
                    cht_remitente = ?;
            `;
        }
        const [rows] = await connMySQL.query(queryIdChat, [remitente]);
        return rows || [];
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.cerrar',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { remitente, estadoChat, estadoGestion, arbol }
        }, 'Error en v1/models/widget/chat.model.js → cerrar');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * CERRAR CHAT AI
const cerrarChatAI = async (remitente, estadoChat, estadoGestion, arbol, controlApi, descripcion, estadoRegistro, responsable) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Primero obtener el ID_CHAT y estado desde tabla activa o histórica
        let queryObtenerId = `
            SELECT cht_id AS ID_CHAT, cht_gestion AS GESTION
            FROM tbl_chat_activo
            WHERE cht_remitente = ?
            LIMIT 1;
        `;
        let [chatRows] = await connMySQL.query(queryObtenerId, [remitente]);
        
        // Si no está en activa, buscar en histórica
        if (!chatRows || chatRows.length === 0) {
            queryObtenerId = `
                SELECT cht_id AS ID_CHAT, cht_gestion AS GESTION
                FROM tbl_chat
                WHERE cht_remitente = ?
                LIMIT 1;
            `;
            [chatRows] = await connMySQL.query(queryObtenerId, [remitente]);
        }
        
        if (chatRows && chatRows.length > 0 && chatRows[0].ID_CHAT) {
            const idChat = chatRows[0].ID_CHAT;
            const gestionActual = chatRows[0].GESTION;
            
            // Generar descripción desde los mensajes antes de cerrar
            let descripcionFinal = descripcion;
            // OPTIMIZACIÓN: No generar descripción desde mensajes si es cierre por Soul Chat
            // para evitar que se "ensucie" la descripción final con resúmenes de conversación.
            const esCierreSoulChat = descripcion && descripcion.includes('servicio de soul chat');
            if (gestionActual === 'Abierto' && estadoGestion === 'Cerrado' && !esCierreSoulChat) {
                try {
                    descripcionFinal = await generarDescripcionDesdeMensajes(idChat, remitente, descripcion);
                    logger.info({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatAI',
                        idChat,
                        remitente,
                        descripcionGenerada: descripcionFinal
                    }, `Descripción generada desde mensajes para chat AI ${idChat}`);
                } catch (errorDesc) {
                    logger.warn({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatAI',
                        idChat,
                        remitente,
                        error: errorDesc.message
                    }, 'Error al generar descripción desde mensajes, usando descripción base');
                    // Continuar con la descripción base si hay error
                }
            }
            
            // Si el chat está actualmente abierto y vamos a cerrarlo, migrar primero
            if (gestionActual === 'Abierto' && estadoGestion === 'Cerrado') {
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrarChatAI',
                    idChat,
                    remitente,
                    gestionActual,
                    estadoGestion
                }, `Iniciando migración: chat y mensajes activos a históricos antes de cerrar chat AI ${idChat}`);
                
                // PASO 1: Primero actualizar tbl_chat_activo cambiando cht_gestion a "Cerrado"
                // Esto asegura que cuando migremos, el chat tenga el estado correcto
                const queryActualizarActivo = `
                    UPDATE tbl_chat_activo
                    SET
                        cht_estado = ?,
                        cht_gestion = ?,
                        cht_arbol = ?,
                        cht_control_api = ?,
                        cht_descripcion = ?,
                        cht_registro = ?,
                        cht_responsable = ?,
                        cht_actualizacion = NOW()
                    WHERE cht_id = ?;
                `;
                await connMySQL.query(queryActualizarActivo, [
                    estadoChat, estadoGestion, arbol, controlApi, descripcionFinal, estadoRegistro, responsable, idChat
                ]);
                
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrarChatAI',
                    idChat,
                    remitente
                }, `Chat ${idChat} actualizado en tbl_chat_activo con cht_gestion = 'Cerrado' antes de migrar`);
                
                // PASO 2: Ahora migrar el chat de tbl_chat_activo a tbl_chat
                // Luego migrar los mensajes que referencian ese cht_id
                // 1. Migrar chat activo a histórico (PRIMERO)
                const migracionChat = await migrarChatActivoAHistorico(idChat);
                if (!migracionChat.success || !migracionChat.chatMigrado) {
                    logger.error({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatAI',
                        idChat,
                        remitente,
                        error: migracionChat.message,
                        chatMigrado: migracionChat.chatMigrado
                    }, 'ERROR CRÍTICO: No se pudo migrar el chat activo a histórico. No se pueden migrar mensajes sin chat.');
                    // Si el chat no se migró, no continuar con los mensajes
                } else {
                    logger.info({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatAI',
                        idChat,
                        remitente,
                        chatMigrado: migracionChat.chatMigrado,
                        chatIdVerificado: migracionChat.chatIdVerificado,
                        mensaje: migracionChat.message
                    }, `Migración de chat completada: chat migrado=${migracionChat.chatMigrado}, ID verificado=${migracionChat.chatIdVerificado}`);
                    
                    // 2. Migrar mensajes activos a históricos (DESPUÉS del chat)
                    // IMPORTANTE: Pasar el ID antiguo del chat activo (idChat) y el nuevo ID generado (migracionChat.nuevoIdChat)
                    // Los mensajes actualizarán msg_fk_id_chat al nuevoIdChat generado por AUTO_INCREMENT
                    const migracionMensajes = await mensajeModel.migrarMensajesActivosAHistoricos(idChat, migracionChat.nuevoIdChat);
                    if (!migracionMensajes.success) {
                        logger.warn({
                            contexto: 'model',
                            recurso: 'chat.cerrarChatAI',
                            idChatActivo: idChat,
                            nuevoIdChat: migracionChat.nuevoIdChat,
                            remitente,
                            error: migracionMensajes.message,
                            mensajesMigrados: migracionMensajes.mensajesMigrados
                        }, 'Advertencia: No se pudieron migrar todos los mensajes, pero el chat ya está migrado');
                    } else {
                        logger.info({
                            contexto: 'model',
                            recurso: 'chat.cerrarChatAI',
                            idChatActivo: idChat,
                            nuevoIdChat: migracionChat.nuevoIdChat,
                            remitente,
                            mensajesMigrados: migracionMensajes.mensajesMigrados
                        }, `Migración de mensajes completada: ${migracionMensajes.mensajesMigrados} mensajes migrados con msg_fk_id_chat=${migracionChat.nuevoIdChat} (nuevo ID)`);
                    }
                }
            } else {
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrarChatAI',
                    idChat,
                    remitente,
                    gestionActual,
                    estadoGestion
                }, 'No se requiere migración: chat no está abierto o no se está cerrando');
            }
        }

        // IMPORTANTE: No hacer UPDATE adicional a tbl_chat aquí
        // La migración (migrarChatActivoAHistorico) ya actualiza tbl_chat con todos los datos de tbl_chat_activo
        // Solo necesitamos retornar el ID del chat desde tbl_chat (ya migrado) o tbl_chat_activo (si aún está abierto)
        let queryIdChat;
        if (estadoGestion === 'Cerrado') {
            // Chat cerrado: buscar en tbl_chat (ya migrado)
            queryIdChat = `
                SELECT
                    cht_id AS ID_CHAT
                FROM
                    tbl_chat
                WHERE
                    cht_remitente = ?;
            `;
        } else {
            // Chat aún abierto: buscar en tbl_chat_activo
            queryIdChat = `
                SELECT
                    cht_id AS ID_CHAT
                FROM
                    tbl_chat_activo
                WHERE
                    cht_remitente = ?;
            `;
        }
        const [rows] = await connMySQL.query(queryIdChat, [remitente]);
        return rows || [];
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.cerrarChatAI',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { remitente, estadoChat, estadoGestion, arbol }
        }, 'Error en v1/models/widget/chat.model.js → cerrarChatAI');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * MIGRAR CHAT ACTIVO A HISTÓRICO (Al cerrar un chat)
const migrarChatActivoAHistorico = async (idChat) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();
        
        // Iniciar transacción para asegurar atomicidad
        await connMySQL.beginTransaction();
        
        try {
            // Verificar si hay un chat activo para este ID_CHAT
            const queryVerificarActivo = `
                SELECT COUNT(*) as total
                FROM tbl_chat_activo
                WHERE cht_id = ?;
            `;
            const [verificarActivo] = await connMySQL.query(queryVerificarActivo, [idChat]);
            
            if (verificarActivo[0].total === 0) {
                // No hay chat activo para migrar
                await connMySQL.commit();
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.migrarChatActivoAHistorico',
                    idChat
                }, `No hay chat activo para migrar (ID: ${idChat})`);
                return {
                    success: true,
                    chatMigrado: false,
                    nuevoIdChat: idChat,
                    message: 'No hay chat activo para migrar'
                };
            }
            
            // IMPORTANTE: Con la nueva lógica de creación, el chat YA EXISTE en tbl_chat desde su creación
            // Solo necesitamos: actualizar el chat en tbl_chat (si hay cambios) y eliminar de tbl_chat_activo
            // El ID se preserva automáticamente porque es el mismo en ambas tablas desde la creación
            
            logger.info({
                contexto: 'model',
                recurso: 'chat.migrarChatActivoAHistorico',
                idChat
            }, `Migrando chat ${idChat} - Actualizando en tbl_chat y eliminando de tbl_chat_activo (ID preservado desde creación)...`);
            
            // Verificar si el chat existe en tbl_chat con este ID (debe existir con la nueva lógica)
            const queryVerificarHistorico = `
                SELECT cht_id, cht_remitente, cht_gestion
                FROM tbl_chat
                WHERE cht_id = ?;
            `;
            const [verificarHistorico] = await connMySQL.query(queryVerificarHistorico, [idChat]);
            const yaExisteEnHistorico = verificarHistorico.length > 0;
            
            // Variables para almacenar el resultado de la migración
            let affectedRows = 0;
            let nuevoIdChat = idChat; // Por defecto, preservar el mismo ID
            
            if (yaExisteEnHistorico) {
                // Comportamiento normal: El chat ya existe en tbl_chat (se creó allí primero)
                // Solo actualizar con los datos más recientes de tbl_chat_activo
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.migrarChatActivoAHistorico',
                    idChat,
                    remitente: verificarHistorico[0]?.cht_remitente
                }, `Chat ${idChat} ya existe en tbl_chat (comportamiento esperado), actualizando con datos más recientes...`);
                
                // IMPORTANTE: Actualizar tbl_chat con TODOS los datos de tbl_chat_activo
                // Esto incluye cht_gestion que debe ser "Cerrado" cuando se migra
                const queryActualizar = `
                    UPDATE tbl_chat
                    SET
                        cht_fecha = (SELECT cht_fecha FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_tipo = (SELECT cht_tipo FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_remitente = (SELECT cht_remitente FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_estado = (SELECT cht_estado FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_gestion = (SELECT cht_gestion FROM tbl_chat_activo WHERE cht_id = ?),  -- Debe ser "Cerrado"
                        cht_arbol = (SELECT cht_arbol FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_control_api = (SELECT cht_control_api FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_control_peticiones = (SELECT cht_control_peticiones FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_resultado_api = (SELECT cht_resultado_api FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_nombres = (SELECT cht_nombres FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_apellidos = (SELECT cht_apellidos FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_numero_cedula = (SELECT cht_numero_cedula FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_pais_residencia = (SELECT cht_pais_residencia FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_ciudad_residencia = (SELECT cht_ciudad_residencia FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_indicativo_pais = (SELECT cht_indicativo_pais FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_numero_celular = (SELECT cht_numero_celular FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_correo_electronico = (SELECT cht_correo_electronico FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_autorizacion_datos_personales = (SELECT cht_autorizacion_datos_personales FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_adjuntos = (SELECT cht_adjuntos FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_ruta_adjuntos = (SELECT cht_ruta_adjuntos FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_descripcion = (SELECT cht_descripcion FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_registro = (SELECT cht_registro FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_responsable = (SELECT cht_responsable FROM tbl_chat_activo WHERE cht_id = ?),
                        cht_actualizacion = NOW()
                    WHERE cht_id = ?;
                `;
                // IMPORTANTE: Son 23 SELECT subqueries + 1 WHERE = 24 parámetros idChat
                const [resultActualizar] = await connMySQL.query(queryActualizar, [
                    idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat,
                    idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat, idChat  // +1 para WHERE
                ]);
                affectedRows = resultActualizar.affectedRows || 0;
                nuevoIdChat = idChat; // Mismo ID preservado
            } else {
                // CASO EXCEPCIONAL: El chat no existe en tbl_chat (no debería pasar con la nueva lógica)
                // Recuperar: insertar desde tbl_chat_activo forzando el ID
                logger.warn({
                    contexto: 'model',
                    recurso: 'chat.migrarChatActivoAHistorico',
                    idChat,
                    mensaje: 'El chat no existe en tbl_chat (caso excepcional - no debería pasar). Recuperando...'
                }, `WARNING: Chat ${idChat} no existe en tbl_chat. Esto no debería pasar con la nueva lógica de creación.`);
                
                // Obtener datos del chat activo
                const queryObtenerChatActivo = `
                    SELECT *
                    FROM tbl_chat_activo
                    WHERE cht_id = ?;
                `;
                const [chatActivo] = await connMySQL.query(queryObtenerChatActivo, [idChat]);
                
                if (!chatActivo || chatActivo.length === 0) {
                    await connMySQL.rollback();
                    logger.error({
                        contexto: 'model',
                        recurso: 'chat.migrarChatActivoAHistorico',
                        idChat
                    }, `ERROR: No se encontró chat activo con ID ${idChat}`);
                    return {
                        success: false,
                        chatMigrado: false,
                        nuevoIdChat: null,
                        message: `No se encontró chat activo con ID ${idChat}`
                    };
                }
                
                const chat = chatActivo[0];
                
                // OPTIMIZACIÓN: No es necesario ajustar AUTO_INCREMENT cuando se inserta con ID explícito
                // MySQL acepta cualquier ID válido cuando se especifica explícitamente en el INSERT
                // Esto elimina el bloqueo de tabla que causaba problemas de concurrencia
                // Insertar forzando el ID específico (recuperación de emergencia)
                const queryInsertar = `
                    INSERT INTO tbl_chat (
                        cht_id,
                        cht_fecha,
                        cht_tipo,
                        cht_remitente,
                        cht_estado,
                        cht_gestion,
                        cht_arbol,
                        cht_control_api,
                        cht_control_peticiones,
                        cht_resultado_api,
                        cht_nombres,
                        cht_apellidos,
                        cht_numero_cedula,
                        cht_pais_residencia,
                        cht_ciudad_residencia,
                        cht_indicativo_pais,
                        cht_numero_celular,
                        cht_correo_electronico,
                        cht_autorizacion_datos_personales,
                        cht_adjuntos,
                        cht_ruta_adjuntos,
                        cht_descripcion,
                        cht_registro,
                        cht_actualizacion,
                        cht_responsable
                    ) VALUES (
                        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                    );
                `;
                
                const [resultMigrar] = await connMySQL.query(queryInsertar, [
                    chat.cht_id,  // PRESERVAR EL MISMO ID (compatibilidad con SoulChat)
                    chat.cht_fecha,
                    chat.cht_tipo,
                    chat.cht_remitente,
                    chat.cht_estado,
                    chat.cht_gestion,
                    chat.cht_arbol,
                    chat.cht_control_api,
                    chat.cht_control_peticiones,
                    chat.cht_resultado_api,
                    chat.cht_nombres,
                    chat.cht_apellidos,
                    chat.cht_numero_cedula,
                    chat.cht_pais_residencia,
                    chat.cht_ciudad_residencia,
                    chat.cht_indicativo_pais,
                    chat.cht_numero_celular,
                    chat.cht_correo_electronico,
                    chat.cht_autorizacion_datos_personales,
                    chat.cht_adjuntos,
                    chat.cht_ruta_adjuntos,
                    chat.cht_descripcion,
                    chat.cht_registro,
                    chat.cht_actualizacion,
                    chat.cht_responsable
                ]);
                
                affectedRows = resultMigrar.affectedRows || 0;
                nuevoIdChat = idChat; // MISMO ID preservado (compatibilidad con SoulChat)
                
                logger.warn({
                    contexto: 'model',
                    recurso: 'chat.migrarChatActivoAHistorico',
                    idChat,
                    affectedRows
                }, `Chat ${idChat} recuperado en tbl_chat (caso excepcional completado)`);
            }
            
            // Verificar que el chat se insertó/actualizó correctamente en tbl_chat
            if (affectedRows === 0) {
                await connMySQL.rollback();
                logger.error({
                    contexto: 'model',
                    recurso: 'chat.migrarChatActivoAHistorico',
                    idChat,
                    affectedRows,
                    nuevoIdChat,
                    mensajeError: 'El chat no se insertó correctamente en tbl_chat. Rollback realizado.'
                }, `ERROR CRÍTICO: Chat ${idChat} no se insertó en tbl_chat. Rollback realizado.`);
                return {
                    success: false,
                    chatMigrado: false,
                    nuevoIdChat: null,
                    message: `ERROR: El chat ${idChat} no se migró correctamente. Rollback realizado.`
                };
            }
            
            // Verificar que el chat existe en tbl_chat con el mismo ID (preservado)
            const queryVerificarMigracion = `
                SELECT cht_id, cht_remitente
                FROM tbl_chat
                WHERE cht_id = ?;
            `;
            const [verificarMigracion] = await connMySQL.query(queryVerificarMigracion, [nuevoIdChat]);
            const chatExisteEnHistorico = verificarMigracion.length > 0;
            
            if (!chatExisteEnHistorico) {
                await connMySQL.rollback();
                logger.error({
                    contexto: 'model',
                    recurso: 'chat.migrarChatActivoAHistorico',
                    idChat,
                    nuevoIdChat,
                    affectedRows,
                    mensajeError: 'El chat no existe en tbl_chat después de la migración. Los mensajes quedarían huérfanos.'
                }, `ERROR CRÍTICO: Chat ${idChat} no existe en tbl_chat después de migración (ID preservado: ${nuevoIdChat}). Rollback realizado.`);
                return {
                    success: false,
                    chatMigrado: false,
                    nuevoIdChat: null,
                    message: `ERROR: El chat ${idChat} no se migró correctamente. Rollback realizado para evitar mensajes huérfanos.`
                };
            }
            
            // El chat existe en tbl_chat con el nuevo ID, proceder a eliminar de la tabla activa
            const queryEliminar = `
                DELETE FROM tbl_chat_activo
                WHERE cht_id = ?;
            `;
            const [resultEliminar] = await connMySQL.query(queryEliminar, [idChat]);
            const eliminadoDeActivo = resultEliminar.affectedRows > 0;
            
            // Confirmar transacción
            await connMySQL.commit();
            
            logger.info({
                contexto: 'model',
                recurso: 'chat.migrarChatActivoAHistorico',
                idChat,
                nuevoIdChat,
                chatExisteEnHistorico: true,
                chatIdVerificado: verificarMigracion[0]?.cht_id,
                chatRemitente: verificarMigracion[0]?.cht_remitente,
                affectedRows,
                eliminadoDeActivo,
                yaExisteEnHistorico
            }, `Migración de chat EXITOSA - Chat ${idChat} migrado preservando el mismo ID (compatibilidad con SoulChat)`);
            
            return {
                success: true,
                chatMigrado: true,
                nuevoIdChat: nuevoIdChat, // MISMO ID preservado (compatibilidad con SoulChat)
                idChatActivo: idChat, // ID del chat activo (mismo que nuevoIdChat)
                message: `Chat ${idChat} migrado exitosamente a tbl_chat preservando el mismo ID (${nuevoIdChat}) para compatibilidad con SoulChat.`
            };
            
        } catch (error) {
            // Rollback en caso de error
            await connMySQL.rollback();
            throw error;
        }
        
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'chat.migrarChatActivoAHistorico',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat }
        }, 'Error en v1/models/widget/chat.model.js → migrarChatActivoAHistorico');
        return {
            success: false,
            chatMigrado: false,
            message: error.message
        };
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * LISTAR CHATS ABIERTOS ANTIGUOS
const listarChatsAbiertosAntiguos = async (tiempoLimiteHoras, fechaActual) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // todo: Sentencia SQL - Consultar SOLO en tabla activa (mucho más rápido)
        // Los chats abiertos solo están en tbl_chat_activo
        const query = `
            SELECT
                cht_id AS ID_CHAT,
                cht_remitente AS REMITENTE,
                cht_fecha AS FECHA_REGISTRO,
                cht_arbol AS ARBOL,
                cht_nombres AS NOMBRES,
                cht_apellidos AS APELLIDOS,
                TIMESTAMPDIFF(HOUR, cht_fecha, ?) AS HORAS_TRANSCURRIDAS
            FROM
                tbl_chat_activo
            WHERE
                cht_gestion = 'Abierto'
            AND
                cht_registro = 'Activo'
            AND
                TIMESTAMPDIFF(HOUR, cht_fecha, ?) >= ?
            ORDER BY
                cht_fecha ASC;
        `;

        // todo: Ejecutar la sentencia
        const [rows] = await connMySQL.query(query, [fechaActual, fechaActual, tiempoLimiteHoras]);
        
        // todo: Retornar respuesta
        return rows || [];
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.listarChatsAbiertosAntiguos',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { tiempoLimiteHoras, fechaActual }
        }, 'Error en v1/models/widget/chat.model.js → listarChatsAbiertosAntiguos');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * CERRAR CHAT POR ID
const cerrarChatPorId = async (idChat, estadoChat, estadoGestion, arbol, controlApi, descripcion, estadoRegistro, responsable) => {
    let connMySQL;
    try {
        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        // Primero obtener el estado actual del chat y remitente desde tabla activa o histórica
        let queryObtenerEstado = `
            SELECT cht_gestion AS GESTION, cht_remitente AS REMITENTE
            FROM tbl_chat_activo
            WHERE cht_id = ?
            LIMIT 1;
        `;
        let [chatRows] = await connMySQL.query(queryObtenerEstado, [idChat]);
        
        // Si no está en activa, buscar en histórica
        if (!chatRows || chatRows.length === 0) {
            queryObtenerEstado = `
                SELECT cht_gestion AS GESTION, cht_remitente AS REMITENTE
                FROM tbl_chat
                WHERE cht_id = ?
                LIMIT 1;
            `;
            [chatRows] = await connMySQL.query(queryObtenerEstado, [idChat]);
        }
        
        if (chatRows && chatRows.length > 0) {
            const gestionActual = chatRows[0].GESTION;
            const remitente = chatRows[0].REMITENTE;
            
            // Generar descripción desde los mensajes antes de cerrar
            let descripcionFinal = descripcion;
            if (gestionActual === 'Abierto' && estadoGestion === 'Cerrado' && remitente) {
                try {
                    descripcionFinal = await generarDescripcionDesdeMensajes(idChat, remitente, descripcion);
                    logger.info({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatPorId',
                        idChat,
                        remitente,
                        descripcionGenerada: descripcionFinal
                    }, `Descripción generada desde mensajes para chat por ID ${idChat}`);
                } catch (errorDesc) {
                    logger.warn({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatPorId',
                        idChat,
                        remitente,
                        error: errorDesc.message
                    }, 'Error al generar descripción desde mensajes, usando descripción base');
                    // Continuar con la descripción base si hay error
                }
            }
            
            // Si el chat está actualmente abierto y vamos a cerrarlo, migrar primero
            if (gestionActual === 'Abierto' && estadoGestion === 'Cerrado') {
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrarChatPorId',
                    idChat,
                    gestionActual,
                    estadoGestion
                }, `Iniciando migración: chat y mensajes activos a históricos antes de cerrar chat por ID ${idChat}`);
                
                // PASO 1: Primero actualizar tbl_chat_activo cambiando cht_gestion a "Cerrado"
                // Esto asegura que cuando migremos, el chat tenga el estado correcto
                const queryActualizarActivo = `
                    UPDATE tbl_chat_activo
                    SET
                        cht_estado = ?,
                        cht_gestion = ?,
                        cht_arbol = ?,
                        cht_control_api = ?,
                        cht_descripcion = ?,
                        cht_registro = ?,
                        cht_responsable = ?,
                        cht_actualizacion = NOW()
                    WHERE cht_id = ?;
                `;
                await connMySQL.query(queryActualizarActivo, [
                    estadoChat, estadoGestion, arbol, controlApi, descripcionFinal, estadoRegistro, responsable, idChat
                ]);
                
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrarChatPorId',
                    idChat
                }, `Chat ${idChat} actualizado en tbl_chat_activo con cht_gestion = 'Cerrado' antes de migrar`);
                
                // PASO 2: Ahora migrar el chat de tbl_chat_activo a tbl_chat
                // Luego migrar los mensajes que referencian ese cht_id
                // 1. Migrar chat activo a histórico (PRIMERO)
                const migracionChat = await migrarChatActivoAHistorico(idChat);
                if (!migracionChat.success || !migracionChat.chatMigrado) {
                    logger.error({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatPorId',
                        idChat,
                        error: migracionChat.message,
                        chatMigrado: migracionChat.chatMigrado
                    }, 'ERROR CRÍTICO: No se pudo migrar el chat activo a histórico. No se pueden migrar mensajes sin chat.');
                    // Si el chat no se migró, no continuar con los mensajes
                } else {
                    logger.info({
                        contexto: 'model',
                        recurso: 'chat.cerrarChatPorId',
                        idChat,
                        chatMigrado: migracionChat.chatMigrado,
                        chatIdVerificado: migracionChat.chatIdVerificado,
                        mensaje: migracionChat.message
                    }, `Migración de chat completada: chat migrado=${migracionChat.chatMigrado}, ID verificado=${migracionChat.chatIdVerificado}`);
                    
                    // 2. Migrar mensajes activos a históricos (DESPUÉS del chat)
                    // IMPORTANTE: Pasar el ID antiguo del chat activo (idChat) y el nuevo ID generado (migracionChat.nuevoIdChat)
                    // Los mensajes actualizarán msg_fk_id_chat al nuevoIdChat generado por AUTO_INCREMENT
                    const migracionMensajes = await mensajeModel.migrarMensajesActivosAHistoricos(idChat, migracionChat.nuevoIdChat);
                    if (!migracionMensajes.success) {
                        logger.warn({
                            contexto: 'model',
                            recurso: 'chat.cerrarChatPorId',
                            idChatActivo: idChat,
                            nuevoIdChat: migracionChat.nuevoIdChat,
                            error: migracionMensajes.message,
                            mensajesMigrados: migracionMensajes.mensajesMigrados
                        }, 'Advertencia: No se pudieron migrar todos los mensajes, pero el chat ya está migrado');
                    } else {
                        logger.info({
                            contexto: 'model',
                            recurso: 'chat.cerrarChatPorId',
                            idChatActivo: idChat,
                            nuevoIdChat: migracionChat.nuevoIdChat,
                            mensajesMigrados: migracionMensajes.mensajesMigrados
                        }, `Migración de mensajes completada: ${migracionMensajes.mensajesMigrados} mensajes migrados con msg_fk_id_chat=${migracionChat.nuevoIdChat} (nuevo ID)`);
                    }
                }
            } else {
                logger.info({
                    contexto: 'model',
                    recurso: 'chat.cerrarChatPorId',
                    idChat,
                    gestionActual,
                    estadoGestion
                }, 'No se requiere migración: chat no está abierto o no se está cerrando');
            }
        }

        // IMPORTANTE: No hacer UPDATE adicional a tbl_chat aquí
        // La migración (migrarChatActivoAHistorico) ya actualiza tbl_chat con todos los datos de tbl_chat_activo
        // Solo retornar true si la migración fue exitosa o si el chat ya estaba cerrado
        if (estadoGestion === 'Cerrado') {
            // Verificar que el chat existe en tbl_chat (ya migrado)
            const queryVerificar = `
                SELECT cht_id
                FROM tbl_chat
                WHERE cht_id = ?;
            `;
            const [rows] = await connMySQL.query(queryVerificar, [idChat]);
            return rows && rows.length > 0;
        } else {
            // Chat aún abierto: verificar en tbl_chat_activo
            const queryVerificar = `
                SELECT cht_id
                FROM tbl_chat_activo
                WHERE cht_id = ?;
            `;
            const [rows] = await connMySQL.query(queryVerificar, [idChat]);
            return rows && rows.length > 0;
        }
    } catch (error) {
        // todo: Capturar el error
        logger.error({
            contexto: 'model',
            recurso: 'chat.cerrarChatPorId',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat, estadoChat, estadoGestion, arbol }
        }, 'Error en v1/models/widget/chat.model.js → cerrarChatPorId');
        return false;
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
};

// * GENERAR DESCRIPCIÓN DESDE MENSAJES DEL CHAT
// Genera una descripción basada en los mensajes de la conversación
const generarDescripcionDesdeMensajes = async (idChat, remitente, descripcionBase) => {
    let connMySQL;
    try {
        connMySQL = await pool.getConnection();
        
        // Obtener mensajes del chat (tanto activos como históricos)
        // Limitar a los primeros 20 mensajes para generar la descripción
        let query = `
            (
                SELECT
                    msg_contenido AS CONTENIDO,
                    msg_tipo AS TIPO,
                    msg_estado AS ESTADO,
                    msg_fecha AS FECHA
                FROM tbl_mensaje_activo
                WHERE msg_fk_id_chat = ? AND msg_remitente = ?
            )
            UNION ALL
            (
                SELECT
                    msg_contenido AS CONTENIDO,
                    msg_tipo AS TIPO,
                    msg_estado AS ESTADO,
                    msg_fecha AS FECHA
                FROM tbl_mensaje
                WHERE msg_fk_id_chat = ? AND msg_remitente = ?
            )
            ORDER BY FECHA ASC
            LIMIT 20;
        `;
        
        const [mensajes] = await connMySQL.query(query, [idChat, remitente, idChat, remitente]);
        
        if (!mensajes || mensajes.length === 0) {
            // Si no hay mensajes, retornar la descripción base
            return descripcionBase || 'Chat sin mensajes.';
        }
        
        // Filtrar mensajes relevantes (excluir saludos, despedidas, mensajes del sistema, formularios)
        const tiposExcluir = ['finChat', 'inicioChat', 'sistema', 'formulario'];
        const mensajesRelevantes = mensajes.filter(msg => {
            const tipo = (msg.TIPO || '').toLowerCase();
            const contenido = (msg.CONTENIDO || '').toLowerCase();
            
            // Excluir mensajes del sistema y formularios (contienen mucho HTML)
            if (tiposExcluir.includes(tipo)) {
                return false;
            }
            
            // Excluir mensajes que contienen formularios HTML (detectados por campos comunes)
            const contieneFormulario = contenido.includes('txt_nombres') || 
                                      contenido.includes('txt_apellidos') || 
                                      contenido.includes('txt_numeroCedula') ||
                                      contenido.includes('select name=') ||
                                      contenido.includes('input-field') ||
                                      contenido.includes('campo-formulario');
            if (contieneFormulario) {
                return false;
            }
            
            // Excluir mensajes que son saludos o despedidas comunes
            const esSaludo = contenido.includes('hola') || contenido.includes('bienvenido') || 
                           contenido.includes('buenos días') || contenido.includes('buenas tardes') ||
                           contenido.includes('buenas noches');
            const esDespedida = contenido.includes('adiós') || contenido.includes('hasta luego') ||
                              contenido.includes('gracias') || contenido.includes('cerrado automáticamente');
            
            // Excluir mensajes muy cortos o solo números
            const esMuyCorto = contenido.trim().length < 5;
            const esSoloNumero = /^\d+$/.test(contenido.trim());
            
            return !esSaludo && !esDespedida && !esMuyCorto && !esSoloNumero;
        });
        
        // Si no hay mensajes relevantes, usar la descripción base
        if (mensajesRelevantes.length === 0) {
            return descripcionBase || 'Chat sin mensajes relevantes.';
        }
        
        // Tomar los primeros 3 mensajes relevantes del usuario (estado = 'Recibido')
        const mensajesUsuario = mensajesRelevantes
            .filter(msg => (msg.ESTADO || '').toLowerCase() === 'recibido')
            .slice(0, 3);
        
        // Si hay mensajes del usuario, crear descripción desde ellos
        if (mensajesUsuario.length > 0) {
            // Extraer texto limpio de los mensajes (sin HTML)
            const textos = mensajesUsuario.map(msg => {
                let texto = msg.CONTENIDO || '';
                // Remover HTML tags
                texto = texto.replace(/<[^>]*>/g, '');
                // Remover espacios múltiples
                texto = texto.replace(/\s+/g, ' ').trim();
                // Limitar a 80 caracteres por mensaje
                return texto.length > 80 ? texto.substring(0, 80) + '...' : texto;
            });
            
            // Crear descripción combinando los textos
            let descripcion = textos.join(' | ');
            
            // Limitar a 255 caracteres (límite del campo cht_descripcion)
            if (descripcion.length > 255) {
                descripcion = descripcion.substring(0, 252) + '...';
            }
            
            // Combinar con la descripción base si existe
            if (descripcionBase && descripcionBase !== descripcion) {
                const descripcionCompleta = `${descripcionBase} | ${descripcion}`;
                return descripcionCompleta.length > 255 
                    ? descripcionCompleta.substring(0, 252) + '...'
                    : descripcionCompleta;
            }
            
            return descripcion;
        }
        
        // Si no hay mensajes del usuario, usar mensajes de cualquier tipo
        const textos = mensajesRelevantes.slice(0, 2).map(msg => {
            let texto = msg.CONTENIDO || '';
            texto = texto.replace(/<[^>]*>/g, '');
            texto = texto.replace(/\s+/g, ' ').trim();
            return texto.length > 100 ? texto.substring(0, 100) + '...' : texto;
        });
        
        let descripcion = textos.join(' | ');
        if (descripcion.length > 255) {
            descripcion = descripcion.substring(0, 252) + '...';
        }
        
        // Combinar con la descripción base si existe
        if (descripcionBase && descripcionBase !== descripcion) {
            const descripcionCompleta = `${descripcionBase} | ${descripcion}`;
            return descripcionCompleta.length > 255 
                ? descripcionCompleta.substring(0, 252) + '...'
                : descripcionCompleta;
        }
        
        return descripcion;
        
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'chat.generarDescripcionDesdeMensajes',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            parametros: { idChat, remitente }
        }, 'Error generando descripción desde mensajes');
        // En caso de error, retornar la descripción base
        return descripcionBase || 'Error al generar descripción desde mensajes.';
    } finally {
        if (connMySQL) connMySQL.release();
    }
};

// ! EXPORTACIONES
module.exports = {
    crear,
    verificarDuplicado,
    formularioInicial,
    filtrar,
    filtrarEnlaces,
    error,
    opcionesControlApi,
    monitor,
    listarArchivosAdjuntos,
    actualizar,
    cerrar,
    cerrarChatAI,
    listarChatsAbiertosAntiguos,
    cerrarChatPorId,
    migrarChatActivoAHistorico,
    generarDescripcionDesdeMensajes,
};