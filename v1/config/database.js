// ! ================================================================================================================================================
// !                                                          CONFIGURACIÓN DE LA BASE DE DATOS
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (24 de Enero de 2025)
// @lastModified Ramón Dario Rozo Torres (24 de Enero de 2025)
// @version 1.0.0
// v1/config/database.js

// ! REQUIRES
const mysql2 = require('mysql2/promise');
const logger = require('../logger');
const { getOrigen, getDestino, getContextoRecurso } = require('../logger/context');

// ! CONFIGURACIÓN DE CONEXIÓN DIRECTA - SIN POOL
// ESTRATEGIA: Conexiones directas que se crean, usan y cierran completamente
// - Sin conexiones sleep: cada conexión se cierra inmediatamente después de usarse
// - Control de concurrencia: semáforo limita conexiones simultáneas para no saturar MySQL
// - Óptimo para evitar conexiones sleep y mantener buen rendimiento

// Configuración de conexión base
const dbConfig = {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: parseInt(process.env.DB_PORT)
};

// Límite de conexiones concurrentes (para no saturar MySQL)
// Valor recomendado: 500-550 para 400-600 usuarios simultáneos con 100% de éxito
const MAX_CONCURRENT_CONNECTIONS = parseInt(process.env.MAX_CONCURRENT_CONNECTIONS);

// Semáforo para controlar conexiones concurrentes
let activeConnections = 0;
const connectionQueue = [];
const maxQueueSize = 2000; // Aumentado para soportar más carga

// Timeout de cola configurable desde .env (default: 30 segundos para alta carga)
const CONNECTION_QUEUE_TIMEOUT = parseInt(process.env.DB_CONNECTION_QUEUE_TIMEOUT);

/**
 * Obtener una conexión directa con control de concurrencia
 * @returns {Promise} Conexión MySQL
 */
const getConnection = async () => {
    // Si hay muchas conexiones activas, esperar en cola
    if (activeConnections >= MAX_CONCURRENT_CONNECTIONS) {
        return new Promise((resolve, reject) => {
            if (connectionQueue.length >= maxQueueSize) {
                reject(new Error('Cola de conexiones llena'));
                return;
            }
            
            connectionQueue.push({ resolve, reject, timestamp: Date.now() });
            
            // Timeout configurable (default: 30 segundos) para evitar esperas indefinidas
            // Aumentado para soportar alta carga sin rechazar conexiones prematuramente
            setTimeout(() => {
                const index = connectionQueue.findIndex(item => item.resolve === resolve);
                if (index !== -1) {
                    connectionQueue.splice(index, 1);
                    reject(new Error(`Timeout esperando conexión después de ${CONNECTION_QUEUE_TIMEOUT}ms`));
                }
            }, CONNECTION_QUEUE_TIMEOUT);
        }).then(() => getConnection());
    }

    // Incrementar contador ANTES de crear la conexión
    activeConnections++;
    
    try {
        // Crear conexión directa
        const connection = await mysql2.createConnection(dbConfig);
        
        // Manejar errores de conexión
        connection.on('error', (err) => {
            logger.error({
                contexto: 'database',
                recurso: 'connection',
                errorMensaje: err.message,
                errorCode: err.code
            }, 'Error en conexión MySQL');
        });
        
        // Agregar método release() para compatibilidad con código existente
        // Cuando los modelos llaman release(), se cierra la conexión completamente
        connection.release = function() {
            try {
                // Cerrar completamente la conexión (no hay pool que reutilizar)
                this.destroy();
            } catch (error) {
                logger.error({
                    contexto: 'database',
                    recurso: 'connection.release',
                    errorMensaje: error.message
                }, 'Error al cerrar conexión en release()');
            } finally {
                // Liberar slot de concurrencia
                releaseConnection();
            }
        };
        
        return connection;
    } catch (error) {
        // Si falla la creación, decrementar contador y procesar cola
        activeConnections--;
        processQueue();
        throw error;
    }
};

/**
 * Liberar una conexión y procesar la cola
 */
const releaseConnection = () => {
    activeConnections--;
    // Procesar siguiente en cola si hay
    processQueue();
};

/**
 * Procesar la cola de conexiones esperando
 */
const processQueue = () => {
    if (connectionQueue.length > 0 && activeConnections < MAX_CONCURRENT_CONNECTIONS) {
        const { resolve } = connectionQueue.shift();
        resolve();
    }
};

// Log informativo
logger.info({
    contexto: 'database',
    host: dbConfig.host,
    database: dbConfig.database,
    maxConcurrentConnections: MAX_CONCURRENT_CONNECTIONS,
    maxQueueSize: maxQueueSize,
    connectionQueueTimeout: CONNECTION_QUEUE_TIMEOUT,
    estrategia: 'Conexiones directas: crear → usar → cerrar completamente (sin sleep)'
}, 'Configuración de conexiones directas MySQL (sin pool)');

// ! HELPERS PARA CONEXIONES DIRECTAS
/**
 * Helper para ejecutar una operación con conexión directa con reintentos automáticos
 * Garantiza que la conexión se cierre completamente después de cada operación
 * 
 * @param {Function} callback - Función que recibe la conexión y debe retornar el resultado
 * @param {Object} options - Opciones adicionales
 * @param {boolean} options.useTransaction - Si es true, inicia una transacción automáticamente
 * @param {string} options.context - Contexto para logging (opcional)
 * @param {number} options.maxRetries - Número máximo de reintentos (default: 2)
 * @param {number} options.retryDelay - Delay entre reintentos en ms (default: 100)
 * @returns {Promise} - Resultado de la función callback
 */
const withConnection = async (callback, options = {}) => {
    const { useTransaction = false, context = 'database', maxRetries = 2, retryDelay = 100 } = options;
    let connMySQL = null;
    let transactionStarted = false;
    let lastError = null;

    // Sistema de reintentos para operaciones críticas
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            // Obtener conexión directa (con control de concurrencia)
            connMySQL = await getConnection();
            
            // Iniciar transacción si se solicita
            if (useTransaction) {
                await connMySQL.beginTransaction();
                transactionStarted = true;
            }

            // Ejecutar la función callback con la conexión
            const result = await callback(connMySQL);

            // Si hay transacción y todo salió bien, hacer commit
            if (transactionStarted) {
                await connMySQL.commit();
            }

            // Éxito: cerrar conexión y liberar recursos antes de retornar
            try {
                connMySQL.destroy();
            } catch (destroyError) {
                // Ignorar errores al destruir en caso de éxito
            }
            releaseConnection();
            
            return result;

        } catch (error) {
            lastError = error;
            
            // Si hay transacción iniciada, hacer rollback
            if (transactionStarted && connMySQL) {
                try {
                    await connMySQL.rollback();
                } catch (rollbackError) {
                    // Ignorar errores de rollback en reintentos
                }
            }

            // Cerrar conexión si existe antes de reintentar
            if (connMySQL) {
                try {
                    connMySQL.destroy();
                } catch (destroyError) {
                    // Ignorar errores al destruir
                }
                connMySQL = null;
                releaseConnection(); // Liberar slot
            }
            transactionStarted = false;

            // Determinar si el error es recuperable y vale la pena reintentar
            const isRetryableError = 
                error.code === 'PROTOCOL_CONNECTION_LOST' ||
                error.code === 'ECONNRESET' ||
                error.code === 'ETIMEDOUT' ||
                error.code === 'ER_LOCK_WAIT_TIMEOUT' ||
                error.message?.includes('Timeout esperando conexión') ||
                error.message?.includes('Cola de conexiones llena');

            // Si no es el último intento y el error es recuperable, reintentar
            if (attempt < maxRetries && isRetryableError) {
                logger.warn({
                    contexto: context,
                    recurso: 'withConnection',
                    intento: attempt + 1,
                    maxIntentos: maxRetries + 1,
                    errorMensaje: error.message,
                    errorCode: error.code
                }, `Error recuperable, reintentando operación (intento ${attempt + 1}/${maxRetries + 1})`);
                
                // Esperar antes de reintentar (backoff exponencial)
                await new Promise(resolve => setTimeout(resolve, retryDelay * Math.pow(2, attempt)));
                continue; // Continuar con el siguiente intento
            }

            // Si no es recuperable o se agotaron los intentos, lanzar error
            logger.error({
                contexto: context,
                recurso: 'withConnection',
                intento: attempt + 1,
                maxIntentos: maxRetries + 1,
                errorMensaje: error.message,
                errorCode: error.code,
                errorStack: error.stack,
                esRecuperable: isRetryableError
            }, 'Error ejecutando operación de base de datos');

            // Re-lanzar el error (solo si no es recuperable o se agotaron los intentos)
            throw error;
        }
    }
    
    // Si llegamos aquí, todos los reintentos fallaron
    throw lastError || new Error('Error desconocido en withConnection');
};

/**
 * Helper para queries simples con conexión directa
 * 
 * @param {string} query - Query SQL a ejecutar
 * @param {Array} params - Parámetros para la query
 * @param {string} context - Contexto para logging (opcional)
 * @returns {Promise} - Resultado de la query
 */
const executeQuery = async (query, params = [], context = 'database') => {
    return await withConnection(async (conn) => {
        const [rows] = await conn.query(query, params);
        return rows;
    }, { context });
};

/**
 * Helper para transacciones con conexión directa
 * 
 * @param {Function} callback - Función que recibe la conexión y debe retornar el resultado
 * @param {Object} options - Opciones adicionales
 * @param {string} options.context - Contexto para logging (opcional)
 * @returns {Promise} - Resultado de la función callback
 */
const withTransaction = async (callback, options = {}) => {
    return await withConnection(callback, { ...options, useTransaction: true });
};

// ! EXPORTACIONES
// Crear objeto compatible con código existente que use pool.getConnection()
const db = {
    // Para compatibilidad: getConnection() funciona igual pero con conexiones directas
    getConnection: getConnection,
    
    // Para compatibilidad: query() funciona igual pero con conexiones directas
    query: async (query, params) => {
        return await withConnection(async (conn) => {
            return await conn.query(query, params);
        });
    },
    
    // Helpers optimizados
    withConnection: withConnection,
    withTransaction: withTransaction,
    executeQuery: executeQuery
};

module.exports = db;

// NOTA: Uso recomendado:
// 
// Para queries simples:
// const [rows] = await db.query('SELECT * FROM tabla WHERE id = ?', [id]);
// 
// Para operaciones con conexión explícita:
// await db.withConnection(async (conn) => {
//     const [rows] = await conn.query('SELECT * FROM tabla WHERE id = ?', [id]);
//     return rows;
// }, { context: 'miModelo.miMetodo' });
// 
// Para transacciones:
// await db.withTransaction(async (conn) => {
//     await conn.query('INSERT INTO tabla1 VALUES (?)', [valor1]);
//     await conn.query('INSERT INTO tabla2 VALUES (?)', [valor2]);
// }, { context: 'miModelo.miMetodo' });