// ! ================================================================================================================================================
// !                                                      MODELOS PARA ARBOL CHAT BOT
// ! ================================================================================================================================================
// @autor Ramón Dario Rozo Torres (24 de Enero de 2025)
// @últimaModificación Ramón Dario Rozo Torres (24 de Enero de 2025)
// @versión 1.0.0
// v1/models/widget/arbolChatBot.model.js

// ! REQUIRES
const pool = require('../../config/database.js');
const path = require('path');
require('dotenv').config({ path: './../../.env' });
const modelChat = require('./chat.model.js');
const modelMensaje = require('./mensaje.model.js');
const dataEstatica = require('../../seeds/dataEstatica.js');
const serviceSoulChat = require('../../services/serviceSoulChat.service.js');
const logger = require('../../logger');
const socketEmitter = require('../../utils/socketEmitter');

// ! NOTA CRÍTICA DE CONCURRENCIA
// Antes existía un `chatData` global mutable, lo cual bajo concurrencia podía mezclar estados entre chats.
// Ahora `chatData` se construye por-request dentro de `arbolChatBot()` y se pasa explícitamente a helpers.

// * HELPER: Verificar si el chat sigue abierto en la tabla activa (tbl_chat_activo)
// Evita condiciones de carrera: si el chat se cierra/migra mientras una llamada a SoulChat está en vuelo,
// no debemos actualizar tbl_chat (histórico) con estados intermedios que pisen el cierre.
const chatSigueAbiertoEnActivoPorId = async (idChat) => {
    let connMySQL;
    try {
        connMySQL = await pool.getConnection();
        const query = `
            SELECT cht_gestion AS GESTION
            FROM tbl_chat_activo
            WHERE cht_id = ?
            LIMIT 1;
        `;
        const [rows] = await connMySQL.query(query, [idChat]);
        return !!(rows && rows.length > 0 && rows[0].GESTION === 'Abierto');
    } catch (error) {
        logger.warn({
            contexto: 'model',
            recurso: 'arbolChatBot.chatSigueAbiertoEnActivoPorId',
            errorMensaje: error.message,
            idChat
        }, 'No se pudo verificar estado en tbl_chat_activo; se asume cerrado para no pisar histórico');
        return false;
    } finally {
        if (connMySQL) connMySQL.release();
    }
};

// ! MODELOS
// * ARBOL CHAT BOT
// OPTIMIZACIÓN: Aceptar datos del chat como parámetro opcional para evitar consultas redundantes
const arbolChatBot = async (remitente, contenido, chatDataPreloaded = null) => {
    
    // Variables
    const defaultData = '-';
    // OPTIMIZACIÓN: Usar datos del chat pre-cargados si están disponibles, sino consultar
    let chat;
    if (chatDataPreloaded) {
        // Si se pasa un objeto directamente (verificarChat[0]), convertirlo a array
        // Si ya es un array, usarlo directamente
        chat = Array.isArray(chatDataPreloaded) ? chatDataPreloaded : [chatDataPreloaded];
    } else {
        chat = await modelChat.filtrar(remitente);
    }
    
    if (!chat || chat.length === 0) {
        logger.warn({
            contexto: 'model',
            recurso: 'arbolChatBot.arbolChatBot',
            remitente
        }, 'Chat no encontrado en arbolChatBot');
        return false;
    }
    
    const idChat = chat[0].ID_CHAT;
    const arbolChat = chat[0].ARBOL;
    const estadoGestionChat = chat[0].GESTION;

    // `chatData` ES LOCAL (por ejecución) para evitar condiciones de carrera entre chats concurrentes.
    const chatData = {
        controlApi: defaultData,
        controlPeticiones: 0,
        resultadoApi: defaultData,
        nombres: defaultData,
        apellidos: defaultData,
        numeroCedula: defaultData,
        paisResidencia: defaultData,
        ciudadResidencia: defaultData,
        indicativoPais: defaultData,
        numeroCelular: defaultData,
        correoElectronico: defaultData,
        autorizacionDatosPersonales: defaultData,
        adjuntos: defaultData,
        rutaAdjuntos: defaultData,
        descripcion: defaultData,
        estadoRegistro: defaultData,
        responsable: defaultData
    };

    // Deserializar los datos después de recuperarlos
    chatData.controlApi = chat[0].CONTROL_API || defaultData;
    chatData.controlPeticiones = parseInt(chat[0].CONTROL_PETICIONES) || 0;
    try {
        chatData.resultadoApi = chat[0].RESULTADO_API && chat[0].RESULTADO_API !== defaultData ? 
            (chat[0].RESULTADO_API === 'Message recived!' ? chat[0].RESULTADO_API : JSON.parse(chat[0].RESULTADO_API)) 
            : defaultData;
    } catch (e) {
        chatData.resultadoApi = chat[0].RESULTADO_API || defaultData;
    }
    chatData.nombres = chat[0].NOMBRES || defaultData;
    chatData.apellidos = chat[0].APELLIDOS || defaultData;
    chatData.numeroCedula = chat[0].NUMERO_CEDULA || defaultData;
    chatData.paisResidencia = chat[0].PAIS_RESIDENCIA || defaultData;
    chatData.ciudadResidencia = chat[0].CIUDAD_RESIDENCIA || defaultData;
    chatData.indicativoPais = chat[0].INDICATIVO_PAIS || defaultData;
    chatData.numeroCelular = chat[0].NUMERO_CELULAR || defaultData;
    chatData.correoElectronico = chat[0].CORREO_ELECTRONICO || defaultData;
    chatData.autorizacionDatosPersonales = chat[0].AUTORIZACION_DATOS_PERSONALES || defaultData;
    chatData.adjuntos = chat[0].ADJUNTOS || defaultData;
    chatData.rutaAdjuntos = chat[0].RUTA_ADJUNTOS || defaultData;
    chatData.descripcion = chat[0].DESCRIPCION || defaultData;
    chatData.estadoRegistro = chat[0].REGISTRO || defaultData;
    chatData.responsable = chat[0].RESPONSABLE || defaultData;

    if (estadoGestionChat !== 'Cerrado') {
        try {
            // todo: Saludo Arbol
            if (arbolChat === 'Saludo' || arbolChat === 'Alerta No Entiendo') {
                if (contenido === '1') {
                    // const pasoArbol = dataEstatica.arbol[2];
                    // const descripcion = 'Se envian las instrucciones de uso del chat web.';
                    // await modelChat.actualizar(idChat, pasoArbol, chatData);
                    // await crearMensaje(idChat, remitente, dataEstatica.estadoMensaje[1], dataEstatica.tipoMensaje[0], dataEstatica.instrucciones, descripcion);
                    
                    // todo: Solicitar Formulario Inicial
                    return await solicitarFormularioInicial(idChat, remitente, chatData);
                } else if (contenido === '2') {
                    return await clienteDesiste(idChat, remitente, chatData);
                } else {
                    return await manejarNoEntiendo(idChat, remitente, chatData);
                }
            }

            // todo: Inicio Arbol
            // if (arbolChat === 'Inicio' || arbolChat === 'inicio' || contenido.toUpperCase() === 'INICIO') {
            //     const pasoArbol = dataEstatica.arbol[0];
            //     chatData.descripcion = 'Se empieza de nuevo el flujo del chat.';
            //     // Actualizar el chat
            //     await modelChat.actualizar(idChat, pasoArbol, chatData);
            //     return await modelMensaje.crear(idChat, remitente, dataEstatica.estadoMensaje[1], dataEstatica.tipoMensaje[0], dataEstatica.saludo, '-', dataEstatica.lecturaMensaje[0], 'Se crea el mensaje de bienvenida.', dataEstatica.estadoRegistro[0], dataEstatica.responsable);
            // }

            // todo: Interaccion AI Soul Arbol
            if (arbolChat === 'Interaccion AI Soul' || arbolChat === 'Alerta No Entiendo') {
                // ! Se refiere a consumir el endpoint de interaccion AI Soul
                const result = await procesarMensajeAISoul(idChat, remitente, contenido, chatData);
                return result || true; // Asegurar que siempre retorne algo válido
            }

            logger.warn({
                contexto: 'model',
                recurso: 'arbolChatBot.arbolChatBot',
                arbolChat,
                idChat,
                remitente
            }, 'No se encontró condición válida para arbolChat');
            return true;
        } catch (error) {
            // todo: Enviar mensaje de error por API
            const api = 'Chat Web Thomas Greg y Sons - IDC Exterior Chatbot ';
            const procesoApi = 'Arbol Chat Bot';
            logger.error({
                contexto: 'model',
                recurso: 'arbolChatBot.arbolChatBot',
                codigoRespuesta: 500,
                errorMensaje: error.message,
                errorStack: error.stack,
                idChat,
                remitente,
                api,
                procesoApi
            }, 'Error en v1/models/widget/arbolChatBot.model.js → arbolChatBot');
            return await errorAPI(api, procesoApi, error, idChat, remitente);
        }
    } else {
        return await chatCerrado(idChat, remitente);
    }
};

// ! FUNCIONES AUXILIARES
// todo: Solicitar Formulario Inicial Arbol
const solicitarFormularioInicial = async (idChat, remitente, chatData) => {
    const solicitarFormularioInicialArbol = dataEstatica.arbol.solicitarFormularioInicial;
    chatData.descripcion = 'Se solicita el formulario inicial.';
    await modelChat.actualizar(idChat, solicitarFormularioInicialArbol, chatData);
    return await crearMensaje(
        idChat,
        remitente,
        dataEstatica.configuracion.estadoMensaje.enviado,
        dataEstatica.configuracion.tipoMensaje.formulario,
        dataEstatica.mensajes.solicitarFormularioInicial,
        chatData.descripcion
    );
};

// todo: Procesar Mensaje AI Soul Arbol
const procesarMensajeAISoul = async (idChat, remitente, contenido, chatData) => {
    
    try {
        // Guard 1: si ya no está en tbl_chat_activo, el chat probablemente fue cerrado/migrado.
        // Evitar procesar/actualizar para no sobrescribir la descripción/arbol final en tbl_chat.
        const sigueAbiertoAntes = await chatSigueAbiertoEnActivoPorId(idChat);
        if (!sigueAbiertoAntes) {
            logger.info({
                contexto: 'model',
                recurso: 'arbolChatBot.procesarMensajeAISoul',
                idChat,
                remitente
            }, 'Chat ya cerrado/migrado antes de procesar mensaje AI Soul; se omite procesamiento');
            return true;
        }

        // Determinar si ya se envió (y fue aceptado) el START a Soul Chat.
        // Se marca mediante chatData.resultadoApi persistiéndose como JSON con { soulChatStart: 'ok' }.
        const resultadoApiParsed = typeof chatData.resultadoApi === 'object' ? chatData.resultadoApi : null;
        const startAceptado = !!(resultadoApiParsed && resultadoApiParsed.soulChatStart === 'ok') || chatData.resultadoApi === 'Message recived!';
        
        // Verificar si ya se enviaron datos del cliente cuando se detectó una solicitud de agente después del primer mensaje
        const datosEnviadosPorSolicitudAgente = !!(resultadoApiParsed && resultadoApiParsed.datosEnviadosPorSolicitudAgente === true);

        // Función para detectar si el cliente solicita hablar con un agente/asesor/persona humana
        const detectarSolicitudAgente = (texto) => {
            if (!texto || typeof texto !== 'string') return false;
            const contenidoLower = texto.toLowerCase().trim();
            
            // Patrones específicos que indican solicitud explícita de contacto con un agente/humano
            const patronesSolicitud = [
                // Patrones con "pasar con" - más flexibles
                /pasar\s+con\s+(un|una|el|la)\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /me\s+puedes\s+pasar\s+con\s+(un|una|el|la)?/i,
                /pásame\s+con\s+(un|una|el|la)?/i,
                /pasar\s+con\s+alguien/i,
                
                // CRÍTICO: Patrones con "pasa" (sin "puedes") - más comunes en español coloquial
                /(me\s+)?pasa\s+con\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /(por\s+favor\s+)?(me\s+)?pasa\s+con\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)(\s+por\s+favor)?/i,
                
                // Patrones con "pasar a" (CRÍTICO: faltaba esta variante)
                /pasar\s+a\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /me\s+puedes\s+pasar\s+a\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)?/i,
                /pásame\s+a\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)?/i,
                /puedes\s+pasar\s+(me\s+)?a\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)?/i,
                
                // CRÍTICO: Patrones con "pasa" + "a" (sin "puedes")
                /(me\s+)?pasa\s+a\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /(por\s+favor\s+)?(me\s+)?pasa\s+a\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)(\s+por\s+favor)?/i,
                
                // Patrones con "hablar con"
                /hablar\s+con\s+(un|una|el|la)\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /hablar\s+con\s+alguien/i,
                /quiero\s+hablar\s+con\s+(un|una|el|la)?/i,
                /necesito\s+hablar\s+con\s+(un|una|el|la)?/i,
                
                // Patrones con "hablar a" o "hablar con"
                /hablar\s+(con|a)\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                
                // Patrones con "conectar"
                /conect(ar|arme|a)\s+con\s+(un|una|el|la)\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /conect(ar|arme|a)\s+con\s+alguien/i,
                
                // Patrones con "necesito" o "quiero" + tipo de persona
                /(necesito|quiero|deseo)\s+(un|una|el|la)\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /(necesito|quiero|deseo)\s+hablar\s+(con|a)/i,
                
                // Patrones de atención humana/personal
                /atención\s+(humana|personal)/i,
                /atencion\s+(humana|personal)/i,
                
                // Patrones con "asistencia" o "ayuda" + de persona humana
                /asistencia\s+de\s+(un|una|el|la)\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                /ayuda\s+de\s+(un|una|el|la)\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                
                // Patrones más genéricos pero específicos
                /(contactar|contacto|llamar|llamada)\s+(con|a)\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)?/i,
                
                // Patrones adicionales para "pasar a" sin artículo (ej: "pasar a agente")
                /(por\s+favor\s+)?(me\s+)?puedes?\s+pasar\s+(me\s+)?a\s+(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)/i,
                
                // CRÍTICO: Patrones más flexibles que capturan variaciones comunes
                /(por\s+favor\s+)?(me\s+)?(pasa|puedes\s+pasar|pásame)\s+(con|a)\s+(un|una|el|la)?\s*(agente|asesor|persona|humano|operador|representante|ejecutivo|profesional)(\s+por\s+favor)?/i,
            ];
            
            // Verificar si alguno de los patrones coincide y devolver el índice del patrón que coincide
            const patronCoincidente = patronesSolicitud.findIndex(patron => patron.test(contenidoLower));
            return patronCoincidente !== -1;
        };

        // Verificar si el cliente solicita hablar con un agente
        const solicitaAgente = detectarSolicitudAgente(contenido);

        // Log para depuración
        logger.info({
            contexto: 'model',
            recurso: 'arbolChatBot.procesarMensajeAISoul',
            idChat,
            remitente,
            contenido: contenido,
            solicitaAgente: solicitaAgente,
            datosEnviadosPorSolicitudAgente: datosEnviadosPorSolicitudAgente,
            startAceptado: startAceptado
        }, `Detección de solicitud de agente - solicitaAgente: ${solicitaAgente}, datosEnviadosPorSolicitudAgente: ${datosEnviadosPorSolicitudAgente}`);

        // Definir si el mensaje actual debe ser START (datos del cliente) o ATTENDING (contenido del usuario)
        // SOLO enviar datos del cliente cuando:
        // - Se detecta un patrón de solicitud de agente (solicitaAgente = true)
        // - Y NO se han enviado datos por solicitud de agente antes (!datosEnviadosPorSolicitudAgente)
        // Si ya se enviaron datos por solicitud de agente, NO volver a enviarlos aunque se detecte otro patrón
        const esMensajeInicial = solicitaAgente && !datosEnviadosPorSolicitudAgente;

        // Log adicional para depuración
        if (solicitaAgente) {
            logger.info({
                contexto: 'model',
                recurso: 'arbolChatBot.procesarMensajeAISoul',
                idChat,
                remitente,
                esMensajeInicial: esMensajeInicial,
                datosEnviadosPorSolicitudAgente: datosEnviadosPorSolicitudAgente,
                estadoMensaje: esMensajeInicial ? 'START' : 'ATTENDING'
            }, `Solicitud de agente detectada - esMensajeInicial: ${esMensajeInicial}, estado: ${esMensajeInicial ? 'START' : 'ATTENDING'}`);
        }

        // Construcción del mensaje legible para Soul Chat
        const mensajeDatosCliente = [
            'Cliente solicita su ayuda, estos son los datos del cliente:',
            `• Nombres: ${chatData.nombres}`,
            `• Apellidos: ${chatData.apellidos}`,
            `• Número de cédula: ${chatData.numeroCedula}`,
            `• País de residencia: ${chatData.paisResidencia}`,
            `• Ciudad de residencia: ${chatData.ciudadResidencia}`,
            `• Indicativo de país: ${chatData.indicativoPais}`,
            `• Número de celular: ${chatData.numeroCelular}`,
            `• Correo Electrónico: ${chatData.correoElectronico}`,
            `• Autorización datos personales: ${chatData.autorizacionDatosPersonales}`,
            `• Solicitud del cliente: ${contenido}`,
        ].join('\n');

        // Función para capitalizar la primera letra del contenido
        const capitalizarPrimeraLetra = (str) => {
            if (!str || typeof str !== 'string') return str;
            return str.charAt(0).toUpperCase() + str.slice(1);
        };

        const mensajeAEnviar = esMensajeInicial ? mensajeDatosCliente : capitalizarPrimeraLetra(typeof contenido === 'string' ? contenido : `${contenido}`);

        // Construir estructura base del mensaje
        const estructuraMensaje = {
            provider: "web",
            canal: 3,
            idChat: idChat,
            remitente: remitente,  // Este es el valor del remitente
            estado: esMensajeInicial ? "START" : "ATTENDING",  // Estado del mensaje, "START" para inicial, "ATTENDING" para siguientes
            mensaje: mensajeAEnviar,  // El mensaje que envías
            type: "TEXT",  // Tipo de mensaje, por ejemplo, "TEXT" o "MEDIA" o "VOICE"
            responsable: dataEstatica.configuracion.responsable // responsable del cliente
        };

        // Solo incluir los datos del cliente si es el mensaje inicial
        if (esMensajeInicial) {
            estructuraMensaje.nombres = chatData.nombres; // nombre del cliente
            estructuraMensaje.apellidos = chatData.apellidos; // apellido del cliente
            estructuraMensaje.numeroCedula = chatData.numeroCedula; // numero de cedula del cliente
            estructuraMensaje.paisResidencia = chatData.paisResidencia; // pais de residencia del cliente
            estructuraMensaje.ciudadResidencia = chatData.ciudadResidencia; // ciudad de residencia del cliente
            estructuraMensaje.indicativoPais = chatData.indicativoPais; // indicativo de pais del cliente
            estructuraMensaje.numeroCelular = chatData.numeroCelular; // numero de celular del cliente
            estructuraMensaje.correoElectronico = chatData.correoElectronico; // correo electronico del cliente
            estructuraMensaje.autorizacionDatosPersonales = chatData.autorizacionDatosPersonales; // autorizacion de datos personales del cliente
            
            // Log para verificar que los datos se están incluyendo
            logger.info({
                contexto: 'model',
                recurso: 'arbolChatBot.procesarMensajeAISoul',
                idChat,
                remitente,
                esMensajeInicial: true,
                datosIncluidos: {
                    nombres: estructuraMensaje.nombres,
                    apellidos: estructuraMensaje.apellidos,
                    numeroCedula: estructuraMensaje.numeroCedula,
                    paisResidencia: estructuraMensaje.paisResidencia,
                    ciudadResidencia: estructuraMensaje.ciudadResidencia,
                    indicativoPais: estructuraMensaje.indicativoPais,
                    numeroCelular: estructuraMensaje.numeroCelular,
                    correoElectronico: estructuraMensaje.correoElectronico
                },
                estado: estructuraMensaje.estado
            }, 'Datos del cliente incluidos en estructuraMensaje (START)');
        }
        
        // Control de intentos
        if (chatData.controlPeticiones <= 5) {
            
            // ? Consumir servicio de AI Soul
            const response = await serviceSoulChat.procesarMensajeAISoul(estructuraMensaje);
            chatData.resultadoApi = response.data;

            // Guard 2: si se cerró/migró durante la espera, NO actualizar el chat.
            const sigueAbiertoDespues = await chatSigueAbiertoEnActivoPorId(idChat);
            if (!sigueAbiertoDespues) {
                logger.info({
                    contexto: 'model',
                    recurso: 'arbolChatBot.procesarMensajeAISoul',
                    idChat,
                    remitente,
                    responseStatus: response?.status
                }, 'Chat fue cerrado/migrado durante llamada a SoulChat; se omite modelChat.actualizar');
                return true;
            }

            // Si la respuesta tiene status 200 o 202
            if (response.status === 200 || response.status === 202) {
                // Variables
                const pasoArbol = dataEstatica.arbol.interaccionAISoul;
                chatData.controlApi = dataEstatica.configuracion.controlApi.success;
                chatData.descripcion = esMensajeInicial
                    ? 'AI Soul ha recibido los datos del cliente (START).'
                    : 'AI Soul ha recibido el mensaje del cliente.';

                // Actualizar el chat
                // Persistimos un flag de inicio exitoso para diferenciar los siguientes mensajes
                try {
                    // Si se enviaron datos por primera vez porque se detectó un patrón de solicitud de agente,
                    // marcar datosEnviadosPorSolicitudAgente como true para que no se vuelvan a enviar
                    const enviarDatosPorSolicitudAgente = esMensajeInicial && solicitaAgente;
                    
                    const persisted = {
                        soulChatStart: esMensajeInicial ? 'ok' : (startAceptado ? 'ok' : 'pending'),
                        // Si se enviaron datos porque se detectó un patrón de solicitud de agente por primera vez, marcarlo
                        datosEnviadosPorSolicitudAgente: enviarDatosPorSolicitudAgente ? true : datosEnviadosPorSolicitudAgente,
                        response: response.data
                    };
                    chatData.resultadoApi = persisted;
                } catch (e) {
                    // Si no se puede envolver, dejamos el data crudo
                    chatData.resultadoApi = response.data;
                }
                const updateResult = await modelChat.actualizar(idChat, pasoArbol, chatData);
                return updateResult || true; // Asegurar que siempre retorne algo válido
            } else {
                // Variables
                const pasoArbol = dataEstatica.arbol.interaccionAISoul;
                chatData.controlPeticiones++;
                chatData.descripcion = 'AI Soul esta presentando una novedad o incidencia técnica.';
                
                // Actualizar el chat
                await modelChat.actualizar(idChat, pasoArbol, chatData);

                // todo: Enviar mensaje de error por API
                const api = 'Soul Chat';
                const procesoApi = 'Procesar Mensaje AI';
                const error = response;
                const errorResult = await errorAPI(api, procesoApi, error, idChat, remitente);
                return errorResult || false;
            }

        } else {
            return await cerrarNovedadTecnicaLimiteIntentos(idChat, remitente, chatData);
        }

    } catch (error) {
        // Variables
        const pasoArbol = dataEstatica.arbol.interaccionAISoul;
        chatData.controlPeticiones++;
        chatData.descripcion = 'AI Soul esta presentando una novedad o incidencia técnica.';
        
        // Actualizar el chat solo si sigue abierto (evitar pisar el histórico si se cerró en medio del flujo)
        const sigueAbiertoEnError = await chatSigueAbiertoEnActivoPorId(idChat);
        if (sigueAbiertoEnError) {
            await modelChat.actualizar(idChat, pasoArbol, chatData);
        }
        
        const api = 'Soul Chat';
        const procesoApi = 'Procesar Mensaje AI';
        logger.error({
            contexto: 'model',
            recurso: 'arbolChatBot.procesarMensajeAISoul',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            idChat,
            remitente,
            api,
            procesoApi,
            controlPeticiones: chatData.controlPeticiones
        }, 'Error en v1/models/widget/arbolChatBot.model.js → procesarMensajeAISoul');
        const errorResult = await errorAPI(api, procesoApi, error, idChat, remitente);
        // Si al incrementar el contador se superó el límite, cerrar inmediatamente
        if (chatData.controlPeticiones > 5) {
            return await cerrarNovedadTecnicaLimiteIntentos(idChat, remitente, chatData);
        }
        return errorResult || false;
    }
};

// // todo: Solicitar Condicion Adjuntos Arbol
// const solicitarCondicionAdjuntos = async (idChat, remitente, contenido) => {
//     const solicitarCondicionAdjuntosArbol = dataEstatica.arbol[17];
//     const descripcion = 'Se solicita adjuntar documentos.';
//     await actualizarChat(idChat, solicitarCondicionAdjuntosArbol, descripcion, chatData);
//     return await crearMensaje(idChat, remitente, dataEstatica.estadoMensaje[1], dataEstatica.tipoMensaje[0], dataEstatica.condicionAdjuntos, descripcion);
// };

// // todo: Procesar Condicion Adjuntos Arbol
// const procesarCondicionAdjuntos = async (idChat, remitente, contenido) => {
//     if (contenido === '1') {
//         chatData.adjuntos = 'Si';
//         return await solicitarConfirmarAdjuntos(idChat, remitente, contenido);
//     } else if (contenido === '2') {
//         chatData.adjuntos = 'No';
//         chatData.rutaAdjuntos = '-';
//         return await solicitarConfirmarEspacioAgendamiento(idChat, remitente);
//     } else {
//         return await manejarNoEntiendoYReintentar(idChat, remitente, 'Condicion Adjuntos');
//     }
// };

// // todo: Solicitar Confirmar Adjuntos Arbol
// const solicitarConfirmarAdjuntos = async (idChat, remitente, contenido) => {
//     const solicitarConfirmarAdjuntosArbol = dataEstatica.arbol[18];
//     const descripcion = 'Se solicita adjuntar documentos.';
//     await actualizarChat(idChat, solicitarConfirmarAdjuntosArbol, descripcion, chatData);
//     return await crearMensaje(idChat, remitente, dataEstatica.estadoMensaje[1], dataEstatica.tipoMensaje[1], dataEstatica.confirmarAdjuntos, descripcion);
// };

// // todo: Enviar los archivos adjuntos
// const procesarArchivosAdjuntos = async (idChat, remitente, contenido) => {
//     const enlacesChat = await modelChat.filtrarEnlaces(idChat);
//     const rutaAdjuntos = enlacesChat.RUTA_ADJUNTOS;
//     const APP_URL = decrypt(process.env.APP_URL);
//     const enlaces = rutaAdjuntos.split('|');
//     // Pasar el valor a la variable global
//     chatData.rutaAdjuntos = rutaAdjuntos;

//     let mensajeEnlaces = '<p id="archivosAdjuntosClienteArbol">✅ <b>Hemos recibido los siguientes archivos adjuntos:</b><br/><br/>';

//     enlaces.forEach(enlace => {
//         const nombreArchivo = enlace.split('/').pop();
//         mensajeEnlaces += `📄 <a href="${APP_URL}${enlace}" target="_blank">${nombreArchivo}</a><br/><br/>`;
//     });

//     mensajeEnlaces += '</p>';

//     const descripcion = 'Enlaces de archivos adjuntos enviados.';
//     await crearMensaje(idChat, remitente, dataEstatica.estadoMensaje[1], dataEstatica.tipoMensaje[2], mensajeEnlaces, descripcion);

//     // Continuar con el siguiente paso en el árbol
//     return await solicitarConfirmarEspacioAgendamiento(idChat, remitente, contenido);
// };

// // todo: Actualizar ruta de adjuntos en chat
// const actualizarRutaAdjuntos = async (idChat, enlaces) => {
//     const query = `
//         UPDATE tbl_chat
//         SET cht_ruta_adjuntos = ?
//         WHERE cht_id = ?;
//     `;
//     return await pool.query(query, [enlaces, idChat]);
// };

// todo: Manejar no entender
const manejarNoEntiendo = async (idChat, remitente, chatData) => {
    try {
        const pasoArbol = dataEstatica.arbol.alertaNoEntiendo;
        chatData.descripcion = 'Se notifica que no se entiende el mensaje.';
        await modelChat.actualizar(idChat, pasoArbol, chatData);
        await crearMensaje(
            idChat,
            remitente,
            dataEstatica.configuracion.estadoMensaje.enviado,
            dataEstatica.configuracion.tipoMensaje.texto,
            dataEstatica.mensajes.alertaNoEntiendo,
            chatData.descripcion
        );
        return true;
    } catch (error) {
        // todo: Enviar mensaje de error por API
        const api = 'Chat Web Thomas Greg y Sons - IDC Exterior Chatbot ';
        const procesoApi = 'Funcion manejarNoEntiendo';
        logger.error({
            contexto: 'model',
            recurso: 'arbolChatBot.manejarNoEntiendo',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            idChat,
            remitente,
            api,
            procesoApi
        }, 'Error en v1/models/widget/arbolChatBot.model.js → manejarNoEntiendo');
        return await errorAPI(api, procesoApi, error, idChat, remitente);
    }
};


// todo: Crear mensaje
const crearMensaje = async (idChat, remitente, estadoMensaje, tipoMensaje, contenido, descripcion) => {
    const enlaces = '-';
    const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
    const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
    const responsable = dataEstatica.configuracion.responsable;
    
    const result = await modelMensaje.crear(idChat, remitente, estadoMensaje, tipoMensaje, contenido, enlaces, lectura, descripcion, estadoRegistro, responsable);
    // NOTA: No emitir aquí por Socket.IO.
    // `modelMensaje.crear()` ya emite el evento `newMessage` correctamente (incluyendo LECTURA/DESCRIPCION),
    // y emitir doble genera condiciones de carrera: el frontend puede recibir primero la versión sin LECTURA,
    // asumir "No Leído" y disparar /mensaje/leer innecesariamente.
    
    return result;
};

// todo: Cliente Desiste Arbol
const clienteDesiste = async (idChat, remitente, chatData) => {
    try {
        const pasoArbol = dataEstatica.arbol.clienteDesiste;
        chatData.descripcion = 'Cliente desiste de continuar con la atención en el sistema.';

        await modelChat.actualizar(idChat, pasoArbol, chatData);

        await crearMensaje(
            idChat,
            remitente,
            dataEstatica.configuracion.estadoMensaje.enviado,
            dataEstatica.configuracion.tipoMensaje.texto,
            dataEstatica.mensajes.clienteDesiste,
            chatData.descripcion
        );

        await modelChat.cerrar(
            remitente,
            dataEstatica.configuracion.estadoChat.recibido,
            dataEstatica.configuracion.estadoGestion.cerrado,
            dataEstatica.arbol.despedida,
            dataEstatica.configuracion.controlApi.success,
            chatData.descripcion,
            dataEstatica.configuracion.estadoRegistro.activo,
            dataEstatica.configuracion.responsable
        );

        chatData.descripcion = 'Se envía mensaje de despedida.';
        return await crearMensaje(
            idChat,
            remitente,
            dataEstatica.configuracion.estadoMensaje.enviado,
            dataEstatica.configuracion.tipoMensaje.finChat,
            dataEstatica.mensajes.despedida,
            chatData.descripcion
        );
    } catch (error) {
        // todo: Enviar mensaje de error por API
        const api = 'Chat Web Thomas Greg y Sons - IDC Exterior Chatbot ';
        const procesoApi = 'Cliente Desiste';
        logger.error({
            contexto: 'model',
            recurso: 'arbolChatBot.clienteDesiste',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            idChat,
            remitente,
            api,
            procesoApi
        }, 'Error en v1/models/widget/arbolChatBot.model.js → clienteDesiste');
        return await errorAPI(api, procesoApi, error, idChat, remitente);
    }
};

// todo: Función para manejar errores de API
const errorAPI = async (api, procesoApi, error, idChat, remitente) => {
    // Variables
    let estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
    let tipoMensaje = dataEstatica.configuracion.tipoMensaje.errorApi;
    let contenidoAlertaErrorAPI = dataEstatica.mensajes.alertaErrorAPI;
    let descripcion = '';
    let resultadoApi = {};

    // Formatear el error dependiendo de la respuesta
    if (error.response && error.response.data) {
        descripcion = `API ${api} → ${error.response.data.title || procesoApi} - ${error.response.data.message || 'Error desconocido'} - Presenta novedad.`;
        resultadoApi = JSON.stringify({
            status: error.response.status,
            message: error.response.data.message,
            error: error.response.data.error,
            api: error.response.data.api
        });
    } else {
        descripcion = `API ${api} → ${procesoApi} - Presenta novedad.`;
        resultadoApi = JSON.stringify({
            status: error.status || 500,
            message: error.message || error.data || 'Error desconocido',
            error: error.toString()
        });
    }

    // todo: Actualizar chat
    const controlApi = dataEstatica.configuracion.controlApi.error;
    let connMySQL;
    try {
        // Si el chat ya se cerró/migró, no sobrescribir la descripción final en tbl_chat.
        // Solo persistir error si el chat sigue en tbl_chat_activo (Abierto).
        const sigueAbierto = await chatSigueAbiertoEnActivoPorId(idChat);
        if (!sigueAbierto) {
            logger.info({
                contexto: 'model',
                recurso: 'arbolChatBot.errorAPI',
                idChat,
                remitente,
                api,
                procesoApi
            }, 'Chat cerrado/migrado; se omite UPDATE errorAPI para no sobrescribir estado final');
            return false;
        }

        // todo: Obtener conexión del pool
        connMySQL = await pool.getConnection();

        const query = `
            UPDATE tbl_chat_activo
            SET 
                cht_descripcion = ?, 
                cht_control_api = ?,
                cht_resultado_api = ?
            WHERE cht_id = ?;
        `;
        await connMySQL.query(query, [descripcion, controlApi, resultadoApi, idChat]);

        await crearMensaje(idChat, remitente, estadoMensaje, tipoMensaje, contenidoAlertaErrorAPI, descripcion);
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'arbolChatBot.errorAPI',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            idChat,
            remitente,
            api,
            procesoApi
        }, 'Error en v1/models/widget/arbolChatBot.model.js → errorAPI');
    } finally {
        // todo: Liberar conexión al pool
        if (connMySQL) connMySQL.release();
    }
    return false;
};

// todo: Cerrar por límite de intentos con mensaje de novedad técnica (Fin Chat)
const cerrarNovedadTecnicaLimiteIntentos = async (idChat, remitente, chatData) => {
    try {
        chatData.descripcion = 'Se presenta novedad con el servicio de Soul Chat, se procede a cerrar el chat por limite de intentos.';
        // Log informativo previo al cierre
        logger.info({
            contexto: 'model',
            recurso: 'arbolChatBot.cerrarNovedadTecnicaLimiteIntentos',
            idChat,
            remitente,
            controlPeticiones: chatData.controlPeticiones,
            descripcion: chatData.descripcion
        }, 'Cierre por límite de intentos');
        await crearMensaje(
            idChat,
            remitente,
            dataEstatica.configuracion.estadoMensaje.enviado,
            dataEstatica.configuracion.tipoMensaje.finChat,
            dataEstatica.mensajes.novedadIncidenciaTecnica,
            chatData.descripcion
        );
        await modelChat.cerrar(
            remitente,
            dataEstatica.configuracion.estadoChat.recibido,
            dataEstatica.configuracion.estadoGestion.cerrado,
            dataEstatica.arbol.despedida,
            dataEstatica.configuracion.controlApi.error,
            chatData.descripcion,
            dataEstatica.configuracion.estadoRegistro.activo,
            dataEstatica.configuracion.responsable
        );
        // Log de éxito de cierre
        logger.info({
            contexto: 'model',
            recurso: 'arbolChatBot.cerrarNovedadTecnicaLimiteIntentos',
            idChat,
            remitente,
            resultado: 'cerrado'
        }, 'Chat cerrado por límite de intentos');
        return false;
    } catch (error) {
        logger.error({
            contexto: 'model',
            recurso: 'arbolChatBot.cerrarNovedadTecnicaLimiteIntentos',
            codigoRespuesta: 500,
            errorMensaje: error.message,
            errorStack: error.stack,
            idChat,
            remitente
        }, 'Error en v1/models/widget/arbolChatBot.model.js → cerrarNovedadTecnicaLimiteIntentos');
        return false;
    }
};

// todo: Crear alerta de inactividad
const crearAlertaInactividad = async (idChatWeb, descripcion, nombreCliente = null) => {
    const chat = await modelChat.filtrar(idChatWeb);
    if (chat.length > 0) {
        const idChat = chat[0].ID_CHAT;
        const remitente = idChatWeb;
        const estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
        const tipoMensaje = dataEstatica.configuracion.tipoMensaje.inactividad;

        // Validar si ya existe un mensaje de inactividad del mismo tipo recientemente (últimos 30 segundos)
        // Esto evita mensajes duplicados si hay múltiples llamadas
        const existeMensajeReciente = await modelMensaje.existeMensajeReciente(
            idChat, 
            remitente, 
            tipoMensaje, 
            descripcion, 
            30 // 30 segundos
        );
        
        if (existeMensajeReciente) {
            logger.warn({
                contexto: 'model',
                recurso: 'arbolChatBot.crearAlertaInactividad',
                idChatWeb,
                descripcion
            }, 'Mensaje de inactividad duplicado detectado, no se creará otro mensaje');
            return false; // No crear mensaje duplicado
        }

        // Validar si el nombre del cliente es válido
        const esNombreValido = nombreCliente && nombreCliente.trim() && nombreCliente !== '-';

        // Construir el contenido del mensaje según el tiempo de inactividad
        let contenido;
        if (descripcion.includes('2 minutos')) {
            contenido = esNombreValido
                ? `<p class=\"alertaInactividadArbol\"><b>Inactividad de 2 minutos.</b><br/><br/>
                    ⏳ Apreciado(a) ${nombreCliente}, hemos notado que lleva 2 minutos de inactividad.<br/><br/>
                    🤔 ¿Necesita ayuda? <br/><br/>
                    💬 Estamos aquí para asistirle. <br/><br/> 
                    👉 Por favor, responda a su última interacción para continuar. 😊</p>`
                : `<p class=\"alertaInactividadArbol\"><b>Inactividad de 2 minutos.</b><br/><br/>
                    ⏳ Apreciado Usuario, hemos notado que lleva 2 minutos de inactividad.<br/><br/>
                    🤔 ¿Necesita ayuda? <br/><br/> 
                    💬 Estamos aquí para asistirle. <br/><br/> 
                    👉 Por favor, responda a su última interacción para continuar. 😊</p>`;
        } else if (descripcion.includes('3 minutos')) {
            contenido = esNombreValido
                ? `<p class=\"alertaInactividadArbol\"><b>Inactividad de 3 minutos.</b><br/><br/>
                    ⏳ Apreciado(a) ${nombreCliente}, lleva 3 minutos de inactividad.<br/><br/>
                    ⚠️ Recuerde que si no responde, la sesión se cerrará automáticamente.<br/><br/>
                    💬 Responda por favor para mantener la conversación activa.</p>`
                : `<p class=\"alertaInactividadArbol\"><b>Inactividad de 3 minutos.</b><br/><br/>
                    ⏳ Apreciado Usuario, lleva 3 minutos de inactividad.<br/><br/>
                    ⚠️ Recuerde que si no responde, la sesión se cerrará automáticamente.<br/><br/>
                    💬 Responda por favor para mantener la conversación activa.</p>`;
        } else if (descripcion.includes('4 minutos')) {
            contenido = esNombreValido
                ? `<p class=\"alertaInactividadArbol\"><b>Inactividad de 4 minutos.</b><br/><br/>
                    ⚠️ Apreciado(a) ${nombreCliente}, su sesión se cerrará en 1 minuto por inactividad.<br/><br/>
                    🚨 ¡Última advertencia! <br/><br/>
                    💬 Responda por favor ahora para mantener la conversación activa. <br/><br/>
                    👉 Si no responde, el chat se cerrará automáticamente. 😔</p>`
                : `<p class=\"alertaInactividadArbol\"><b>Inactividad de 4 minutos.</b><br/><br/>
                    ⚠️ Apreciado Usuario, su sesión se cerrará en 1 minuto por inactividad.<br/><br/>
                    🚨 ¡Última advertencia! <br/><br/>
                    💬 Responda por favor ahora para mantener la conversación activa. <br/><br/>
                    👉 Si no responde, el chat se cerrará automáticamente. 😔</p>`;
        }

        const enlaces = '-';
        // IMPORTANTE: Los mensajes de inactividad se marcan como "Leido" porque se muestran automáticamente en la ventana
        const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
        const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
        const responsable = dataEstatica.configuracion.responsable;

        const resultadoCreacion = await modelMensaje.crear(idChat, remitente, estadoMensaje, tipoMensaje, contenido, enlaces, lectura, descripcion, estadoRegistro, responsable);
        
        // Log para confirmar que se creó con estado Leido
        if (resultadoCreacion) {
            logger.info({
                contexto: 'model',
                recurso: 'arbolChatBot.crearAlertaInactividad',
                idChatWeb,
                descripcion,
                lectura: 'Leido',
                mensaje: 'Mensaje de inactividad creado y marcado como Leido (se muestra automáticamente)'
            }, 'Alerta de inactividad creada como Leido');
        }
        
        return resultadoCreacion;
    }
};

// todo: Crear mensaje de cierre por inactividad
const crearMensajeCierreInactividad = async (idChatWeb) => {
    const chat = await modelChat.filtrar(idChatWeb);
    if (chat.length > 0) {
        const idChat = chat[0].ID_CHAT;
        const remitente = idChatWeb;
        const estadoMensaje = dataEstatica.configuracion.estadoMensaje.enviado;
        const tipoMensaje = dataEstatica.configuracion.tipoMensaje.finChat;
        
        // Construir nombre completo desde nombres y apellidos
        const nombres = chat[0].NOMBRES || null;
        const apellidos = chat[0].APELLIDOS || null;
        const nombreCliente = (nombres && apellidos) 
            ? `${nombres.trim()} ${apellidos.trim()}`.trim()
            : (nombres ? nombres.trim() : null);
        
        // Validar si el nombre del cliente es válido
        const esNombreValido = nombreCliente && nombreCliente.trim() && nombreCliente !== '-';
        
        // Construir contenido del mensaje con o sin nombre
        const contenido = esNombreValido
            ? `<p class=\"mensajeCierreInactividadArbol\"><b>Chat cerrado por inactividad</b><br/><br/>
            🚫 Apreciado(a) ${nombreCliente}, su sesión ha finalizado debido a un periodo prolongado de inactividad (5 minutos). <br/><br/>
            💬 ¡Estamos aquí para ayudarle! 😊<br/><br/>
            👉 <b>Por favor, cierre esta ventana y vuelva a abrir el chat para iniciar una nueva conversación.</b></p>`
            : `<p class=\"mensajeCierreInactividadArbol\"><b>Chat cerrado por inactividad</b><br/><br/>
            🚫 Su sesión ha finalizado debido a un periodo prolongado de inactividad (5 minutos). <br/><br/>
            💬 ¡Estamos aquí para ayudarle! 😊<br/><br/>
            👉 <b>Por favor, cierre esta ventana y vuelva a abrir el chat para iniciar una nueva conversación.</b></p>`;
        
        const enlaces = '-';
        const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
        const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
        const responsable = dataEstatica.configuracion.responsable;
        const descripcion = 'Chat cerrado por inactividad.';

        await modelMensaje.crear(idChat, remitente, estadoMensaje, tipoMensaje, contenido, enlaces, lectura, descripcion, estadoRegistro, responsable);
    }
};

// todo: Chat cerrado
const chatCerrado = async (idChat, remitente) => {
    const enlaces = '-';
    const lectura = dataEstatica.configuracion.lecturaMensaje.leido;
    const estadoRegistro = dataEstatica.configuracion.estadoRegistro.activo;
    const responsable = dataEstatica.configuracion.responsable;
    const descripcion = 'Este chat está actualmente cerrado.'
    return await crearMensaje(
        idChat,
        remitente,
        dataEstatica.configuracion.estadoMensaje.enviado,
        dataEstatica.configuracion.tipoMensaje.finChat,
        dataEstatica.mensajes.chatDiferenteAbierto,
        descripcion,
        enlaces,
        lectura,
        estadoRegistro,
        responsable
    );
};

// ! EXPORTACIONES
module.exports = {
    arbolChatBot,
    // actualizarRutaAdjuntos,
    // procesarArchivosAdjuntos,
    crearAlertaInactividad,
    crearMensajeCierreInactividad,
};