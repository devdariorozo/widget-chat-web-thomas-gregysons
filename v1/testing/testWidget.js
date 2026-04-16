// ! ================================================================================================================================================
// !                                              SCRIPT DE TESTING - WIDGET CHAT
// ! ================================================================================================================================================
// @autor Ramón Dario Rozo Torres
// @últimaModificación Ramón Dario Rozo Torres
// @versión 1.0.0
// v1/testing/testWidget.js

// ! REQUIRES
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const axios = require('axios');
const { io } = require('socket.io-client');
const logger = require('../logger');

// ! OPTIMIZACIONES PARA PRUEBAS DE ESTRÉS
// * Aumentar límites del sistema para soportar muchas conexiones simultáneas
process.setMaxListeners(0); // Sin límite de event listeners

// * Configurar límites de conexiones HTTP
const http = require('http');
const https = require('https');
http.globalAgent.maxSockets = Infinity;
https.globalAgent.maxSockets = Infinity;

// ! CONFIGURACIÓN
// * URL base del widget (del .env o como argumento)
const WIDGET_URL = process.argv[2] || process.env.APP_URL;

// * Número total de turnos de conversación (cada turno = mensaje usuario)
const NUMERO_TURNOS = 20;

// * Número de usuarios simultáneos a simular (cambiar según necesidad para pruebas de carga)
const USUARIOS_SIMULTANEOS = 400;

// * Delay entre mensajes del usuario en milisegundos (opcional, para evitar saturar)
const DELAY_ENTRE_MENSAJES = 1000;

// * Tiempo de espera para la respuesta del servidor en milisegundos
const ESPERA_RESPUESTA = 2000;

// * Usar Socket.IO para conexiones en tiempo real (true/false)
const USAR_SOCKET_IO = true;

// * Modo silencioso: reduce logging detallado durante pruebas de estrés masivas (true/false)
// * Útil para pruebas con muchos usuarios simultáneos para evitar saturar logs
const MODO_SILENCIOSO = process.env.MODO_SILENCIOSO === 'true' || false;

// * Mensajes de prueba predefinidos (para simular diferentes mensajes del usuario)
const MENSAJES_PRUEBA = [
    "Hola, necesito información sobre las votaciones en colombia.",
    "¿Cuándo son las próximas elecciones?",
    "¿Qué documentos necesito para votar?",
    "¿Dónde puedo consultar mi lugar de votación?",
    "Gracias por la información",
    "¿Hay algún requisito especial?",
    "Perfecto, eso me ayuda mucho",
    "¿Puedo cambiar mi lugar de votación?",
    "Entendido, gracias",
    "Muy bien, ya tengo toda la información que necesitaba",
    "Necesito más detalles",
    "¿Cuál es el proceso completo?",
    "¿Hay algún costo asociado?",
    "¿Puedo hacerlo en línea?",
    "Excelente, muchas gracias"
];

// ! FUNCIONES AUXILIARES
// * Generar un ID de chat único
const generarIdChatWeb = (index) => {
    return `TEST_WIDGET_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 9)}`;
};

// * Obtener un mensaje aleatorio de la lista
const obtenerMensajeAleatorio = () => {
    return MENSAJES_PRUEBA[Math.floor(Math.random() * MENSAJES_PRUEBA.length)];
};

// * Crear cliente HTTP con configuración
const crearClienteHTTP = (baseURL) => {
    return axios.create({
        baseURL,
        timeout: 30000,
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        },
        validateStatus: (status) => status < 600 // Aceptar todos los códigos de estado para análisis
    });
};

// * Función para crear un chat
const crearChat = async (idChatWeb, clienteHTTP) => {
    try {
        const inicio = Date.now();
        const response = await clienteHTTP.post('/widget/chat/crear', {
            idChatWeb
        });
        const tiempo = Date.now() - inicio;
        
        return {
            success: response.status === 200,
            idChatWeb,
            status: response.status,
            tiempo: `${tiempo}ms`,
            data: response.data || null,
            timestamp: new Date().toISOString()
        };
    } catch (error) {
        return {
            success: false,
            idChatWeb,
            status: error.response?.status || 'N/A',
            tiempo: error.response ? `${Date.now() - (Date.now() - (error.response.config?.timeout || 30000))}ms` : 'TIMEOUT',
            error: error.message,
            errorData: error.response?.data || null,
            timestamp: new Date().toISOString()
        };
    }
};

// * Función para enviar un mensaje
const enviarMensaje = async (idChatWeb, mensaje, clienteHTTP) => {
    try {
        const inicio = Date.now();
        const response = await clienteHTTP.post('/widget/mensaje/crear', {
            idChatWeb,
            mensaje
        });
        const tiempo = Date.now() - inicio;
        
        return {
            success: response.status === 200,
            idChatWeb,
            mensaje,
            status: response.status,
            tiempo: `${tiempo}ms`,
            data: response.data || null,
            timestamp: new Date().toISOString()
        };
    } catch (error) {
        return {
            success: false,
            idChatWeb,
            mensaje,
            status: error.response?.status || 'N/A',
            tiempo: error.response ? `${Date.now() - (Date.now() - (error.response.config?.timeout || 30000))}ms` : 'TIMEOUT',
            error: error.message,
            errorData: error.response?.data || null,
            timestamp: new Date().toISOString()
        };
    }
};

// * Función para conectar Socket.IO
const conectarSocket = (idChatWeb, widgetUrl) => {
    return new Promise((resolve, reject) => {
        try {
            const socket = io(widgetUrl, {
                reconnection: true,
                reconnectionDelay: 1000,
                reconnectionDelayMax: 5000,
                reconnectionAttempts: 5,
                timeout: 30000, // Aumentado para pruebas de estrés
                transports: ['websocket', 'polling'],
                // Optimizaciones para muchas conexiones simultáneas
                forceNew: true, // Forzar nueva conexión (no reutilizar)
                upgrade: true,
                rememberUpgrade: false
            });

            let conectado = false;
            let unido = false;

            socket.on('connect', () => {
                conectado = true;
                // Unirse al chat
                socket.emit('joinChat', { chatId: idChatWeb });
            });

            socket.on('joinedChat', (data) => {
                unido = true;
                resolve({ socket, conectado: true, unido: true });
            });

            socket.on('connect_error', (error) => {
                if (!conectado) {
                    reject(error);
                }
            });

            socket.on('error', (error) => {
                logger.warn({
                    contexto: 'testing',
                    recurso: 'testWidget.conectarSocket',
                    idChatWeb,
                    error: error.message || error
                }, 'Error en Socket.IO');
            });

            // Timeout de conexión (aumentado para pruebas de estrés)
            setTimeout(() => {
                if (!conectado || !unido) {
                    socket.disconnect();
                    resolve({ socket, conectado, unido: false });
                }
            }, 30000); // Aumentado de 10s a 30s para pruebas de estrés
        } catch (error) {
            reject(error);
        }
    });
};

// * Función para esperar respuesta
const esperarRespuesta = async (tiempoEspera = ESPERA_RESPUESTA) => {
    await new Promise(resolve => setTimeout(resolve, tiempoEspera));
};

// * Función para simular un usuario completo
const simularUsuario = async (usuarioIndex, turnosPorUsuario, widgetUrl) => {
    const idChatWeb = generarIdChatWeb(usuarioIndex);
    const clienteHTTP = crearClienteHTTP(widgetUrl);
    const resultados = [];
    let socket = null;
    
    if (!MODO_SILENCIOSO) {
        logger.info({
            contexto: 'testing',
            recurso: 'testWidget.simularUsuario',
            usuarioIndex,
            idChatWeb,
            turnosPorUsuario
        }, `🔄 Iniciando simulación de usuario - Usuario ${usuarioIndex + 1} (${idChatWeb})`);
    }
    
    try {
        // 1. Crear chat
        if (!MODO_SILENCIOSO) {
            console.log(`   👤 Usuario ${usuarioIndex + 1} → Creando chat...`);
        }
        const resultadoCrearChat = await crearChat(idChatWeb, clienteHTTP);
        resultados.push({
            tipo: 'crear_chat',
            ...resultadoCrearChat
        });
        
        if (!resultadoCrearChat.success) {
            logger.error({
                contexto: 'testing',
                recurso: 'testWidget.simularUsuario',
                usuarioIndex,
                idChatWeb,
                error: resultadoCrearChat.error,
                status: resultadoCrearChat.status
            }, `✗ Usuario ${usuarioIndex + 1} - Error al crear chat`);
            if (!MODO_SILENCIOSO) {
                console.log(`   ❌ Error al crear chat: ${resultadoCrearChat.error || resultadoCrearChat.status}`);
            }
            return resultados;
        }
        
        if (!MODO_SILENCIOSO) {
            console.log(`   ✅ Chat creado exitosamente (${resultadoCrearChat.tiempo})`);
        }
        
        // 2. Conectar Socket.IO si está habilitado
        if (USAR_SOCKET_IO) {
            try {
                if (!MODO_SILENCIOSO) {
                    console.log(`   🔌 Conectando Socket.IO...`);
                }
                const socketResult = await conectarSocket(idChatWeb, widgetUrl);
                socket = socketResult.socket;
                if (!MODO_SILENCIOSO) {
                    if (socketResult.conectado && socketResult.unido) {
                        console.log(`   ✅ Socket.IO conectado y unido al chat`);
                    } else {
                        console.log(`   ⚠️  Socket.IO conectado pero no unido al chat`);
                    }
                }
            } catch (error) {
                if (!MODO_SILENCIOSO) {
                    console.log(`   ⚠️  Error conectando Socket.IO: ${error.message}`);
                }
                logger.warn({
                    contexto: 'testing',
                    recurso: 'testWidget.simularUsuario',
                    usuarioIndex,
                    idChatWeb,
                    error: error.message
                }, 'Error conectando Socket.IO, continuando sin Socket.IO');
            }
        }
        
        // 3. Enviar mensajes
        for (let turno = 0; turno < turnosPorUsuario; turno++) {
            const numeroTurno = turno + 1;
            const mensaje = turno === 0 
                ? MENSAJES_PRUEBA[0] // Primer mensaje siempre es el inicial
                : obtenerMensajeAleatorio(); // Mensajes siguientes aleatorios
            
            if (!MODO_SILENCIOSO) {
                console.log(`   💬 Usuario ${usuarioIndex + 1} [Turno ${numeroTurno}/${turnosPorUsuario}] → Enviando: "${mensaje.substring(0, 50)}${mensaje.length > 50 ? '...' : ''}"`);
            }
            
            const resultado = await enviarMensaje(idChatWeb, mensaje, clienteHTTP);
            resultados.push({
                tipo: 'enviar_mensaje',
                numeroTurno,
                ...resultado
            });
            
            if (resultado.success) {
                if (!MODO_SILENCIOSO) {
                    logger.info({
                        contexto: 'testing',
                        recurso: 'testWidget.simularUsuario',
                        usuarioIndex,
                        numeroTurno,
                        status: resultado.status,
                        tiempo: resultado.tiempo
                    }, `✓ Usuario ${usuarioIndex + 1} - Turno ${numeroTurno}/${turnosPorUsuario} enviado exitosamente`);
                    
                    console.log(`   ✅ Mensaje enviado exitosamente (${resultado.tiempo})`);
                }
            } else {
                // Siempre loggear errores, incluso en modo silencioso
                logger.error({
                    contexto: 'testing',
                    recurso: 'testWidget.simularUsuario',
                    usuarioIndex,
                    numeroTurno,
                    error: resultado.error,
                    status: resultado.status
                }, `✗ Usuario ${usuarioIndex + 1} - Turno ${numeroTurno}/${turnosPorUsuario} falló`);
                
                if (!MODO_SILENCIOSO) {
                    console.log(`   ❌ Error en turno ${numeroTurno}: ${resultado.error || resultado.status}`);
                }
                
                // Si hay error 429 (rate limit), esperar más tiempo
                if (resultado.status === 429) {
                    const retryAfter = resultado.errorData?.retryAfter || 60;
                    if (!MODO_SILENCIOSO) {
                        console.log(`   ⏳ Rate limit alcanzado, esperando ${retryAfter} segundos...`);
                    }
                    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
                }
            }
            
            // Delay entre turnos del mismo usuario
            if (turno < turnosPorUsuario - 1 && DELAY_ENTRE_MENSAJES > 0) {
                await esperarRespuesta(DELAY_ENTRE_MENSAJES);
            }
        }
        
        // 4. Desconectar Socket.IO si está conectado
        if (socket && socket.connected) {
            socket.disconnect();
            if (!MODO_SILENCIOSO) {
                console.log(`   🔌 Socket.IO desconectado`);
            }
        }
        
        if (!MODO_SILENCIOSO) {
            console.log(`   ✅ Usuario ${usuarioIndex + 1} - Conversación completada (${turnosPorUsuario} turnos)\n`);
        }
        
    } catch (error) {
        logger.error({
            contexto: 'testing',
            recurso: 'testWidget.simularUsuario',
            usuarioIndex,
            idChatWeb,
            errorMensaje: error.message,
            errorStack: error.stack
        }, `Error crítico en simulación de usuario ${usuarioIndex + 1}`);
        
        console.log(`   ❌ Error crítico: ${error.message}\n`);
    }
    
    return resultados;
};

// ! FUNCIÓN PRINCIPAL
const ejecutarTest = async () => {
    console.log('\n========================================================================================');
    console.log('                           ♦♦♦ TESTING WIDGET CHAT - INICIANDO ♦♦♦');
    console.log('========================================================================================\n');
    
    console.log('📋 Configuración:');
    console.log(`   • URL del Widget: ${WIDGET_URL}`);
    console.log(`   • Total de turnos por usuario: ${NUMERO_TURNOS}`);
    console.log(`   • Usuarios simultáneos: ${USUARIOS_SIMULTANEOS}`);
    console.log(`   • Delay entre mensajes: ${DELAY_ENTRE_MENSAJES}ms`);
    console.log(`   • Espera respuesta: ${ESPERA_RESPUESTA}ms`);
    console.log(`   • Usar Socket.IO: ${USAR_SOCKET_IO ? 'Sí' : 'No'}`);
    console.log(`   • Modo silencioso: ${MODO_SILENCIOSO ? 'Sí' : 'No'}`);
    console.log('\n');
    
    // Advertencia sobre límites del sistema
    if (USUARIOS_SIMULTANEOS >= 500) {
        console.log('⚠️  ADVERTENCIA: Prueba de estrés con muchos usuarios simultáneos');
        console.log('   • Asegúrate de que el sistema tenga suficientes recursos');
        console.log('   • Considera aumentar límites del sistema operativo:');
        console.log('     - ulimit -n 65535  (file descriptors)');
        console.log('     - ulimit -u 32768  (procesos)');
        console.log('   • El sistema acepta ~600 conexiones según backlog.md');
        console.log('   • Para pruebas de estrés reales, puede exceder este límite\n');
    }
    
    const inicioTotal = Date.now();
    const todosLosResultados = [];
    
    logger.info({
        contexto: 'testing',
        recurso: 'testWidget.ejecutarTest',
        configuracion: {
            widgetUrl: WIDGET_URL,
            numeroTurnos: NUMERO_TURNOS,
            usuariosSimultaneos: USUARIOS_SIMULTANEOS,
            delayEntreMensajes: DELAY_ENTRE_MENSAJES,
            esperaRespuesta: ESPERA_RESPUESTA,
            usarSocketIO: USAR_SOCKET_IO,
            modoSilencioso: MODO_SILENCIOSO
        }
    }, 'Iniciando testing de Widget Chat - Prueba de estrés con usuarios simultáneos');
    
    // Verificar conectividad antes de empezar
    try {
        console.log('🔍 Verificando conectividad con el servidor...');
        const clienteTest = crearClienteHTTP(WIDGET_URL);
        await clienteTest.get('/widget/chat/web');
        console.log('✅ Servidor accesible\n');
    } catch (error) {
        console.log(`⚠️  Advertencia: No se pudo verificar conectividad: ${error.message}`);
        console.log('   Continuando con el test de todas formas...\n');
    }
    
    // Crear array de promesas para simular usuarios en paralelo
    // IMPORTANTE: Todas las promesas se crean primero para iniciar simultáneamente
    console.log(`🚀 Creando ${USUARIOS_SIMULTANEOS} usuarios simultáneos...`);
    const promesasUsuarios = [];
    const inicioCreacion = Date.now();
    
    for (let i = 0; i < USUARIOS_SIMULTANEOS; i++) {
        // Crear promesa inmediatamente (no esperar, solo crear)
        promesasUsuarios.push(simularUsuario(i, NUMERO_TURNOS, WIDGET_URL));
    }
    
    const tiempoCreacion = Date.now() - inicioCreacion;
    console.log(`✅ ${USUARIOS_SIMULTANEOS} usuarios creados en ${tiempoCreacion}ms`);
    console.log(`🔄 Ejecutando todas las simulaciones en paralelo (prueba de estrés real)...\n`);
    
    // Ejecutar todas las simulaciones en paralelo (PRUEBA DE ESTRÉS REAL)
    // Promise.allSettled ejecuta todas las promesas simultáneamente
    const resultadosPorUsuario = await Promise.allSettled(promesasUsuarios);
    
    console.log(`✅ Todas las simulaciones completadas\n`);
    
    // Consolidar todos los resultados
    resultadosPorUsuario.forEach((resultado, index) => {
        if (resultado.status === 'fulfilled') {
            todosLosResultados.push(...resultado.value);
        } else {
            logger.error({
                contexto: 'testing',
                recurso: 'testWidget.ejecutarTest',
                usuarioIndex: index,
                error: resultado.reason?.message || 'Error desconocido'
            }, `Error en simulación de usuario ${index + 1}`);
            todosLosResultados.push({
                tipo: 'error_critico',
                usuarioIndex: index,
                error: resultado.reason?.message || 'Error desconocido',
                success: false
            });
        }
    });
    
    const tiempoTotal = Date.now() - inicioTotal;
    
    // Calcular estadísticas
    const resultadosCrearChat = todosLosResultados.filter(r => r.tipo === 'crear_chat');
    const resultadosMensajes = todosLosResultados.filter(r => r.tipo === 'enviar_mensaje');
    
    const chatsExitosos = resultadosCrearChat.filter(r => r.success).length;
    const chatsFallidos = resultadosCrearChat.filter(r => !r.success).length;
    const mensajesExitosos = resultadosMensajes.filter(r => r.success).length;
    const mensajesFallidos = resultadosMensajes.filter(r => !r.success).length;
    
    // Calcular estadísticas generales
    const totalOperaciones = todosLosResultados.length;
    const totalOperacionesExitosas = chatsExitosos + mensajesExitosos;
    const totalOperacionesFallidas = chatsFallidos + mensajesFallidos;
    const tasaExitoGeneral = totalOperaciones > 0
        ? ((totalOperacionesExitosas / totalOperaciones) * 100).toFixed(2)
        : 0;
    
    const tasaExitoChats = resultadosCrearChat.length > 0 
        ? ((chatsExitosos / resultadosCrearChat.length) * 100).toFixed(2)
        : 0;
    const tasaExitoMensajes = resultadosMensajes.length > 0
        ? ((mensajesExitosos / resultadosMensajes.length) * 100).toFixed(2)
        : 0;
    
    // Calcular tiempos promedio
    const tiemposChats = resultadosCrearChat
        .filter(r => r.success && r.tiempo)
        .map(r => parseInt(r.tiempo.replace('ms', '')));
    const tiempoPromedioChats = tiemposChats.length > 0
        ? (tiemposChats.reduce((a, b) => a + b, 0) / tiemposChats.length).toFixed(2)
        : 0;
    
    const tiemposMensajes = resultadosMensajes
        .filter(r => r.success && r.tiempo)
        .map(r => parseInt(r.tiempo.replace('ms', '')));
    const tiempoPromedioMensajes = tiemposMensajes.length > 0
        ? (tiemposMensajes.reduce((a, b) => a + b, 0) / tiemposMensajes.length).toFixed(2)
        : 0;
    
    // Analizar códigos de estado HTTP
    const statusCodes = {};
    todosLosResultados.forEach(r => {
        if (r.status) {
            statusCodes[r.status] = (statusCodes[r.status] || 0) + 1;
        }
    });
    
    // Mostrar resultados
    console.log('\n========================================================================================');
    console.log('                           ♦♦♦ TESTING WIDGET CHAT - RESULTADOS ♦♦♦');
    console.log('========================================================================================\n');
    
    console.log('📊 Estadísticas Generales:');
    console.log(`   • Tasa de éxito general: ${tasaExitoGeneral}%`);
    console.log(`   • Total de operaciones: ${totalOperaciones}`);
    console.log(`   • Operaciones exitosas: ${totalOperacionesExitosas} (${tasaExitoGeneral}%)`);
    console.log(`   • Operaciones fallidas: ${totalOperacionesFallidas} (${(100 - parseFloat(tasaExitoGeneral)).toFixed(2)}%)`);
    console.log(`   • Tiempo total: ${tiempoTotal}ms (${(tiempoTotal / 1000).toFixed(2)}s)`);
    console.log(`   • Usuarios simulados: ${USUARIOS_SIMULTANEOS}`);
    console.log(`   • Turnos por usuario: ${NUMERO_TURNOS}`);
    console.log('\n');
    
    console.log('💬 Estadísticas de Chats:');
    console.log(`   • Total de chats creados: ${resultadosCrearChat.length}`);
    console.log(`   • Chats exitosos: ${chatsExitosos} (${tasaExitoChats}%)`);
    console.log(`   • Chats fallidos: ${chatsFallidos}`);
    console.log(`   • Tiempo promedio por chat: ${tiempoPromedioChats}ms`);
    console.log('\n');
    
    console.log('📨 Estadísticas de Mensajes:');
    console.log(`   • Total de mensajes enviados: ${resultadosMensajes.length}`);
    console.log(`   • Mensajes exitosos: ${mensajesExitosos} (${tasaExitoMensajes}%)`);
    console.log(`   • Mensajes fallidos: ${mensajesFallidos}`);
    console.log(`   • Tiempo promedio por mensaje: ${tiempoPromedioMensajes}ms`);
    console.log('\n');
    
    // Mostrar códigos de estado HTTP
    if (Object.keys(statusCodes).length > 0) {
        console.log('📈 Códigos de Estado HTTP:');
        Object.entries(statusCodes)
            .sort((a, b) => b[1] - a[1])
            .forEach(([status, count]) => {
                const emoji = status >= 200 && status < 300 ? '✅' : status === 429 ? '⚠️' : '❌';
                console.log(`   ${emoji} ${status}: ${count} ocurrencias`);
            });
        console.log('\n');
    }
    
    // Mostrar detalles de errores si los hay
    const errores = todosLosResultados.filter(r => !r.success);
    if (errores.length > 0) {
        console.log('❌ Errores encontrados:');
        const erroresUnicos = {};
        errores.forEach(error => {
            const key = `${error.status || 'N/A'}_${error.error || 'Sin error'}`;
            if (!erroresUnicos[key]) {
                erroresUnicos[key] = {
                    count: 0,
                    status: error.status,
                    error: error.error,
                    tipo: error.tipo
                };
            }
            erroresUnicos[key].count++;
        });
        
        Object.values(erroresUnicos)
            .sort((a, b) => b.count - a.count)
            .slice(0, 10) // Mostrar solo los 10 más comunes
            .forEach((error, index) => {
                console.log(`   ${index + 1}. Tipo: ${error.tipo} | Status: ${error.status} | Error: ${error.error || 'N/A'}`);
                console.log(`      Ocurrencias: ${error.count}`);
                console.log('');
            });
    }
    
    console.log('========================================================================================\n');
    
    logger.info({
        contexto: 'testing',
        recurso: 'testWidget.ejecutarTest',
        estadisticas: {
            tiempoTotal: `${tiempoTotal}ms`,
            usuariosSimultaneos: USUARIOS_SIMULTANEOS,
            chatsExitosos,
            chatsFallidos,
            tasaExitoChats: `${tasaExitoChats}%`,
            mensajesExitosos,
            mensajesFallidos,
            tasaExitoMensajes: `${tasaExitoMensajes}%`,
            totalOperaciones,
            totalOperacionesExitosas,
            totalOperacionesFallidas,
            tasaExitoGeneral: `${tasaExitoGeneral}%`,
            tiempoPromedioChats: `${tiempoPromedioChats}ms`,
            tiempoPromedioMensajes: `${tiempoPromedioMensajes}ms`,
            statusCodes
        }
    }, 'Testing de Widget Chat completado');
    
    return {
        tiempoTotal,
        usuariosSimultaneos: USUARIOS_SIMULTANEOS,
        chatsExitosos,
        chatsFallidos,
        tasaExitoChats: parseFloat(tasaExitoChats),
        mensajesExitosos,
        mensajesFallidos,
        tasaExitoMensajes: parseFloat(tasaExitoMensajes),
        totalOperaciones,
        totalOperacionesExitosas,
        totalOperacionesFallidas,
        tasaExitoGeneral: parseFloat(tasaExitoGeneral),
        tiempoPromedioChats: parseFloat(tiempoPromedioChats),
        tiempoPromedioMensajes: parseFloat(tiempoPromedioMensajes),
        statusCodes,
        resultados: todosLosResultados
    };
};

// ! EJECUTAR SI SE LLAMA DIRECTAMENTE
if (require.main === module) {
    ejecutarTest()
        .then((resultados) => {
            console.log('\n========================================================================================');
            console.log('                           ♦♦♦ TESTING WIDGET CHAT - COMPLETADO ♦♦♦');
            console.log('========================================================================================');
            console.log('📊 Resumen final:');
            console.log(`   • Tasa de éxito general: ${resultados.tasaExitoGeneral}%`);
            console.log(`   • Total de operaciones: ${resultados.totalOperaciones}`);
            console.log(`   • Operaciones exitosas: ${resultados.totalOperacionesExitosas}`);
            console.log(`   • Operaciones fallidas: ${resultados.totalOperacionesFallidas}`);
            console.log(`   • Usuarios simulados: ${resultados.usuariosSimultaneos}`);
            console.log(`   • Turnos por usuario: ${NUMERO_TURNOS}`);
            console.log(`   • Tasa de éxito chats: ${resultados.tasaExitoChats}%`);
            console.log(`   • Tasa de éxito mensajes: ${resultados.tasaExitoMensajes}%`);
            console.log(`   • Tiempo total: ${(resultados.tiempoTotal / 1000).toFixed(2)}s`);
            console.log('========================================================================================\n');
            process.exit(0);
        })
        .catch((error) => {
            console.error('❌ Error ejecutando testing:', error);
            logger.error({
                contexto: 'testing',
                recurso: 'testWidget',
                errorMensaje: error.message,
                errorStack: error.stack
            }, 'Error ejecutando testing de Widget Chat');
            process.exit(1);
        });
}

// ! EXPORTACIONES
module.exports = {
    ejecutarTest,
    crearChat,
    enviarMensaje,
    simularUsuario,
    conectarSocket
};

