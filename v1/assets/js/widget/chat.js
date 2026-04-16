// ! ================================================================================================================================================
// !                                                      CHAT WEB
// ! ================================================================================================================================================
// @author Ramón Dario Rozo Torres (24 de Enero de 2025)
// @lastModified Ramón Dario Rozo Torres (24 de Enero de 2025)
// @version 1.0.0
// v1/assets/js/widget/chat.js

// ! VARIABLES GLOBALES
let chatWeb = '';
let idChatWeb = '';
let inactividadInterval;
let reintentoInterval; // Declarar fuera para que sea accesible
var tempText = '';
let ultimaActividad = Date.now();
let tiempoInactividad = 0;
let umbralesNotificados = []; // <-- NUEVO: Para llevar registro de umbrales notificados
let ultimoUmbralAlcanzado = 0; // <-- NUEVO: Para rastrear el último umbral alcanzado
let formularioEnviado = false;
let debounceTimeout; // Para evitar múltiples llamadas seguidas
let vigilanciaActiva = false; // Para saber si la vigilancia está activa
let typingIndicatorVisible = false; // Para saber si el typing indicator está visible
let error429Manejado = false; // Para evitar manejar múltiples veces el mismo error 429
let countdown429Interval = null; // Para controlar el countdown del error 429
// Estado: esperando respuesta (SoulChat/Agente). Sirve para mostrar “en cola” y pausar inactividad.
let esperandoRespuestaExterna = false;
let esperaExternaAvisoTimeout = null;
// Registro local de mensajes ya renderizados para evitar duplicados visuales
const renderedMessageIds = new Set();
// Control de estado para evitar múltiples envíos simultáneos
let enviandoMensaje = false; // Flag para controlar si ya se está enviando un mensaje
let chatFinalizado = false; // Indica si el chat ha sido cerrado definitivamente
let socketReconectando = false; // Indica si el socket está intentando reconectar
let ultimaSincronizacion = null; // Timestamp de la última sincronización

// ! VARIABLES GLOBALES PARA WATCHDOG DE CONTENTFORMTEXTO
let watchdogContentFormTextoInterval = null; // Intervalo del watchdog que monitorea contentFormTexto
let ultimoEstadoContentFormTexto = null; // Último estado conocido de contentFormTexto (para detectar cambios)
let contadorCorreccionesContentFormTexto = 0; // Contador de correcciones realizadas (para debugging)
let debugContentFormTexto = false; // Flag para activar/desactivar logs de debugging de contentFormTexto

// ! SOCKET.IO CONFIGURATION
let socket; // Variable global para el socket

// ! EVENTOS DE ACTIVIDAD
// Eventos que se disparan frecuentemente (necesitan debounce)
const eventosFrecuentes = [
    'mousemove',
    'scroll',
    'touchmove',
    'pointermove'
];

// Eventos que se disparan ocasionalmente (no necesitan debounce)
const eventosOcasionales = [
    'mousedown',
    'keypress',
    'touchstart',
    'touchend',
    'pointerdown',
    'pointerup',
    'click',
    'input',
    'focus'
];

// ! INICIALIZAR MODAL TERMINOS Y CONDICIONES
$(function () {
    $('#modalTerminos').modal();
    $('#modalTerminos').modal('open');
    $('#modalTerminos').modal('close');
})

// ! INICIALIZAR DROPIFY
$(document).ready(function () {
    const maxFiles = 5;
    const fileList = $('#file-list');
    let currentFiles = [];
    const txtMensaje = document.getElementById('txt_mensaje');

    const dropify = $('.dropify').dropify({
        messages: {
            default: 'Arrastre y suelte sus archivos y/o haz clic aquí',
            replace: 'Arrastre y suelte sus archivos o haz clic para reemplazar',
            remove: 'Eliminar',
            error: 'Lo siento, el archivo es demasiado grande'
        },
        error: {
            fileSize: 'El tamaño del archivo es demasiado grande ({{ value }} max).',
            fileExtension: 'Este tipo de archivo no está permitido.'
        }
    });

    const dropifyInstance = dropify.data('dropify');

    $('#input-file-now').on('change', function (event) {

        const files = Array.from(event.target.files);

        // Validar si no hay archivos adjuntos
        if (files.length === 0) {
            return;
        }

        const allowedExtensions = ['pdf', 'xls', 'xlsx', 'jpg', 'png', 'doc', 'docx'];
        const maxSizeMB = 5;

        const validFiles = files.filter(file => {
            const fileExtension = file.name.split('.').pop().toLowerCase();
            const fileSizeMB = file.size / 1024 / 1024;

            const dropifyMessageElement = $('.dropify-wrapper .dropify-message p').first();

            if (!allowedExtensions.includes(fileExtension)) {
                const errorMessage = `Extensión no permitida - `;
                dropifyMessageElement.text(errorMessage + 'Arrastre y suelte sus archivos y/o haz clic aquí');
                dropifyInstance.showError('fileExtension');
                dropifyInstance.clearElement();
                return false;
            }

            if (fileSizeMB > maxSizeMB) {
                const errorMessage = `El archivo ${file.name} supera el tamaño máximo permitido de ${maxSizeMB} MB. `;
                dropifyMessageElement.text(errorMessage + 'Arrastre y suelte sus archivos y/o haz clic aquí');
                dropifyInstance.showError('fileSize');
                dropifyInstance.clearElement();
                return false;
            }

            return true;
        });

        if (currentFiles.length + validFiles.length > maxFiles) {
            const errorMessage = 'Solo se permite adjuntar un máximo de 5 archivos. ';
            const dropifyMessageElement = $('.dropify-wrapper .dropify-message p').first();
            dropifyMessageElement.text(errorMessage + 'Arrastre y suelte sus archivos y/o haz clic aquí');
            dropifyInstance.showError('fileSize');
            dropifyInstance.clearElement();
            return;
        }

        validFiles.forEach(file => {
            currentFiles.push(file);
            const fileItem = $('<div>').addClass('file-item');
            const fileName = $('<span>').addClass('file-name').text(file.name);
            const fileSize = $('<span>').addClass('file-size').text((file.size / 1024 / 1024).toFixed(2) + ' MB');
            const removeButton = $('<button>').text('X').addClass('remove-file').on('click', function () {
                fileItem.remove();
                currentFiles = currentFiles.filter(f => f !== file);
                if (currentFiles.length < maxFiles) {
                    $('#input-file-now').parent().show();
                }
                if (currentFiles.length === 0) {
                    txtMensaje.value = '';
                }
            });
            fileItem.append(fileName, fileSize, removeButton);
            fileList.append(fileItem);
        });

        // Limpiar el contenedor después de agregar archivos
        dropifyInstance.clearElement();

        if (currentFiles.length >= maxFiles) {
            $('#input-file-now').parent().hide();
        }

        // Restablecer el valor del input para limpiar la selección
        $('#input-file-now').val('');
    });

    // * Evento para el botón "Adjuntar"
    $('#btnAdjuntar').on('click', function () {
        // Validar si no hay archivos adjuntos
        if (currentFiles.length === 0) {
            return; // Salir de la función
        }

        // Código existente para adjuntar archivos
        const allowedExtensions = ['pdf', 'xls', 'xlsx', 'jpg', 'png', 'doc', 'docx'];
        const invalidFiles = currentFiles.filter(file => {
            const fileExtension = file.name.split('.').pop().toLowerCase();
            return !allowedExtensions.includes(fileExtension);
        });

        if (invalidFiles.length > 0) {
            alert('Algunos archivos tienen extensiones no permitidas.');
            return;
        }

        const formData = new FormData();
        currentFiles.forEach(file => {
            formData.append('archivos', file);
        });

        formData.append('idChatWeb', idChatWeb);
        formData.append('mensaje', 'Adjunto archivos a la conversación.');

        const enviarArchivos = () => {
            fetch('/widget/mensaje/adjuntarArchivos', {
                method: 'POST',
                headers: {
                    'origin': window.location.origin
                },
                body: formData,
            })
                .then(async response => {
                    // Verificar si la respuesta es un error 429
                    if (response.status === 429) {
                        const errorData = await response.json();

                        // OCULTAR INMEDIATAMENTE EL FORMULARIO AL DETECTAR ERROR 429
                        const contentFormTexto = document.getElementById('contentFormTexto');
                        contentFormTexto.classList.add('hide');
                        //console.log('🚨 Formulario ocultado INMEDIATAMENTE por error 429 (vigilancia)');

                        manejarError429HTTP(errorData);
                        return { status: 429, message: 'Límite de API excedido' };
                    }
                    return response.json();
                })
                .then(async (data) => {
                    if (!data) return; // Si no hay data (error 429), salir
                    if (data.status === 200) {
                        $('#contentAdjuntos').addClass('hide');
                        // Solo mostrar el formulario si ya apareció "datos-diligenciados"
                        if (verificarOpcionesServiciosMostradas()) {
                            limpiarYEnfocarTextarea();
                        }
                        const resultListar = await listarMensajeNoLeido();
                        // Solo hacer scroll si hay mensajes nuevos
                        if (resultListar && resultListar.mensajesNuevos) {
                            await desplazarScrollVentana();
                            await desplazarScrollConversacion();
                        }
                    } else {
                        console.log('❌ Error en v1/assets/js/widget/chat.js → btnAdjuntar.enviarArchivos ', data.message);
                    }
                })
                .catch(error => {
                    console.log('❌ Error en v1/assets/js/widget/chat.js → btnAdjuntar.enviarArchivos ', error);
                });
        };

        enviarArchivos();
    });
});

// ! EL FRONTEND NO BLOQUEA - SOLO REACCIONA A RESPUESTAS DEL MIDDLEWARE
// Se eliminaron todos los interceptores que bloqueaban el frontend
// El middleware es quien controla el flujo de mensajes

// ! INTERCEPTAR ERRORES DEL IFRAME
window.addEventListener('message', function (event) {
    // Verificar si el mensaje contiene información de error 429
    if (event.data && event.data.type === 'error' && event.data.status === 429) {
        //console.log('🚫 Error 429 detectado desde iframe');
        if (!error429Manejado) {
            manejarError429Global(event.data.retryAfter);
        }
    }
});

// ! LEER DOCUMENTO
document.addEventListener('DOMContentLoaded', async (event) => {

    await obtenerInfoWidgetChatWeb();

    // Contenedor de formulario de texto
    const contentFormTexto = document.getElementById('contentFormTexto');
    // Contenedor de formulario de adjuntos
    const contentAdjuntos = document.getElementById('contentAdjuntos');
    // Campo de mensaje
    const txtMensaje = document.getElementById('txt_mensaje');
    // Botón de enviar
    const btnEnviar = document.getElementById('btnEnviar');
    // Ocultar contenedor de adjuntos
    contentAdjuntos.classList.add('hide');

    // * SI EL CHAT ES NUEVO
    if (chatWeb === 'Crear') {
        limpiarContenidoAnterior();
        mostrarIndicadorCarga();
        const resultListar = await listarMensajeNoLeido();
        ocultarIndicadorCarga();
        ocultarCapaPreload();
        if (resultListar && resultListar.mensajesNuevos) {
            await desplazarScrollVentana();
            await desplazarScrollConversacion();
        }
        agregarEtiquetasRemitente();
        txtMensaje.focus();
        // * EVENTO CLICK EN EL BOTÓN ENVIAR
        btnEnviar.addEventListener('click', async () => {
            await manejarEnvioMensaje();
        });
        // * EVENTO ENTER EN EL TEXTAREA
        txtMensaje.addEventListener('keydown', async (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                await manejarEnvioMensaje();
            }
        });
        // * EVENTO KEYUP EN EL TEXTAREA
        txtMensaje.addEventListener('keyup', (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
            }
        });
        // NO iniciar refresco automático aquí
    }

    if (chatWeb === 'Minimizar') {
        limpiarContenidoAnterior();
        await listarConversacion();
        ocultarCapaPreload();
        agregarEtiquetasRemitente();
        // Polling eliminado: ahora usamos Socket.IO para mensajes en tiempo real
    }
    
    // Iniciar watchdog de contentFormTexto
    iniciarWatchdogContentFormTexto();
});

// ! MANEJAR ENVÍO DE MENSAJE DESDE EL EVENTO CLICK
async function manejarEnvioMensaje() {
    if (chatFinalizado) return;
    const hayError429Activo = document.querySelector('.mensaje-error-429');
    if (hayError429Activo) return;

    const txtMensaje = document.getElementById('txt_mensaje');
    const mensaje = txtMensaje.value.trim();
    if (mensaje === '') {
        txtMensaje.focus();
        return;
    }
    if (enviandoMensaje) return;

    enviandoMensaje = true;
    const contentFormTexto = document.getElementById('contentFormTexto');
    contentFormTexto.classList.add('hide');
    mostrarTypingIndicator();
    contentFormTexto.classList.add('hide');

    // Congelar mensaje para este ciclo; reintentos usan siempre este texto, nunca el textarea.
    const mensajeOriginal = txtMensaje.value;
    await iniciarProcesoEnvioMensaje(mensajeOriginal);
}

// ! INICIAR PROCESO DE ENVÍO CON REINTENTOS
async function iniciarProcesoEnvioMensaje(mensajeOriginal) {
    const enviarMensajeConReintento = async () => {
        const resultEnviarMensaje = await enviarMensaje(mensajeOriginal);

        if (esEnvioExitoso(resultEnviarMensaje.status)) {
            clearInterval(reintentoInterval);
            reintentoInterval = null;
            //console.log('✅ Mensaje enviado exitosamente');            

            // Limpiar el campo solo cuando el envío sea exitoso
            const txtMensaje = document.getElementById('txt_mensaje');
            txtMensaje.value = txtMensaje.value.replace(/\n/g, '');
            txtMensaje.value = '';
            txtMensaje.style.height = 'auto';
            if (window.M && M.textareaAutoResize) {
                M.textareaAutoResize(txtMensaje);
            }

            // Liberar flag de envío
            enviandoMensaje = false;
            //console.log('🔄 Flag enviandoMensaje liberado (éxito)');

            // LISTAR INMEDIATAMENTE LOS MENSAJES NO LEÍDOS PARA MOSTRAR EL MENSAJE DEL USUARIO RÁPIDAMENTE
            // Comentado porque ahora Socket.IO maneja la visualización en tiempo real
            //console.log('⚡ Listando mensajes no leídos inmediatamente después de enviar');
            // const resultListar = await listarMensajeNoLeido();

            // Solo hacer scroll si hay mensajes nuevos
            // if (resultListar && resultListar.mensajesNuevos) {
            //     await desplazarScrollVentana();
            //     await desplazarScrollConversacion();
            // }

            // TYPING INDICATOR YA MOSTRADO ANTERIORMENTE AL HACER CLICK EN ENVIAR
            // Si aún no aparece "datos-diligenciados", no hacer nada (el formulario inicial sigue activo)

        } else if (resultEnviarMensaje.status === 409) {
            clearInterval(reintentoInterval);
            reintentoInterval = null;
            const retryAfter = resultEnviarMensaje.retryAfter;
            const errorData = {
                message: resultEnviarMensaje.message || 'Demasiados mensajes enviados. Intenta nuevamente más tarde.',
                retryAfter: retryAfter
            };
            const contentFormTexto = document.getElementById('contentFormTexto');
            contentFormTexto.classList.add('hide');
            enviandoMensaje = false;
            manejarError429HTTP(errorData);

        } else if (resultEnviarMensaje.status === 429) {
            clearInterval(reintentoInterval);
            reintentoInterval = null;
            enviandoMensaje = false;

        } else {
            // Reintentar solo cuando NO es éxito (200/202/'success') ni 409/429.
            //console.log('❌ Error en el envío del mensaje, reintentando en 30 segundos:', resultEnviarMensaje);

            // LISTAR MENSAJES INMEDIATAMENTE AUN EN CASO DE ERROR PARA MOSTRAR RÁPIDAMENTE
            //console.log('⚡ Listando mensajes no leídos inmediatamente (caso error)');
            const resultListar = await listarMensajeNoLeido();
            // Solo hacer scroll si hay mensajes nuevos
            if (resultListar && resultListar.mensajesNuevos) {
                await desplazarScrollVentana();
                await desplazarScrollConversacion();
            }
        }
    };

    if (reintentoInterval) {
        clearInterval(reintentoInterval);
        reintentoInterval = null;
    }
    reintentoInterval = setInterval(() => {
        const hayError429Activo = document.querySelector('.mensaje-error-429');
        if (hayError429Activo) {
            clearInterval(reintentoInterval);
            reintentoInterval = null;
            return;
        }
        enviarMensajeConReintento();
    }, 30000);
    await enviarMensajeConReintento(); // Intentar enviar el mensaje inmediatamente
}

// ! ENVIAR FORMULARIO INICIAL
const observadorFormulario = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
        if (mutation.addedNodes.length) {
            // ! INICIALIZAR SELECT2
            $('#txt_paisResidencia').select2({
                allowClear: true,
                language: 'es',
                placeholder: 'Seleccione un país',
                width: '100%'
            }).on("select2:open", function () {
                $('#txt_paisResidencia').siblings('.select2-label').removeClass('active-ok').addClass('active');
            }).on("select2:select", function (e) {
                valida_txt_paisResidencia();
                if ($('#txt_paisResidencia').val()) {
                    $('#txt_paisResidencia').siblings('.select2-label').removeClass('active').addClass('active-ok');
                } else {
                    $('#txt_paisResidencia').siblings('.select2-label').removeClass('active');
                }

                // Obtener el elemento seleccionado
                const selectedOption = e.params.data.element;
                const indicativo = selectedOption.getAttribute('data-indicativo') || '';
                // Actualizar el campo de indicativo
                $('#txt_indicativoPais').val(indicativo);

                // Reposicionar el label si es necesario (Materialize)
                const labelIndicativoPais = document.querySelector('label[for="txt_indicativoPais"]');
                if (indicativo && labelIndicativoPais) {
                    labelIndicativoPais.classList.add('active');
                }
                // Validar el campo indicativo si tienes función
                if (typeof valida_txt_indicativoPais === 'function') {
                    valida_txt_indicativoPais();
                }

            }).on("select2:close", function () {
                valida_txt_paisResidencia();
                if ($('#txt_paisResidencia').val()) {
                    $('#txt_paisResidencia').siblings('.select2-label').removeClass('active').addClass('active-ok');
                } else {
                    $('#txt_paisResidencia').siblings('.select2-label').removeClass('active');
                }
            });

            const btn_Continuar = document.getElementById('btn_Continuar');
            if (btn_Continuar && !btn_Continuar.hasListener) {
                // Desconectar el observador una vez que encontramos el botón
                observadorFormulario.disconnect();

                // Marcar que ya tiene un listener
                btn_Continuar.hasListener = true;

                // Agregar el evento click al botón
                btn_Continuar.addEventListener('click', async () => {
                    try {
                        // Validar todos los campos
                        const validaciones = await Promise.all([
                            valida_txt_nombres(),
                            valida_txt_apellidos(),
                            valida_txt_numeroCedula(),
                            valida_txt_paisResidencia(),
                            valida_txt_ciudadResidencia(),
                            valida_txt_indicativoPais(),
                            valida_txt_numeroCelular(),
                            valida_txt_correoElectronico(),
                            valida_txt_autorizacionDatosPersonales()
                        ]);

                        // Si alguna validación falló, detener el envío
                        if (validaciones.includes(false)) {
                            return;
                        }

                        // Deshabilitar el botón mientras se envían los mensajes
                        btn_Continuar.disabled = true;

                        // Crear un objeto con los valores a enviar
                        const camposFormulario = {
                            nombres: document.getElementById('txt_nombres').value.trim(),
                            apellidos: document.getElementById('txt_apellidos').value.trim(),
                            numeroCedula: document.getElementById('txt_numeroCedula').value.trim(),
                            paisResidencia: document.getElementById('txt_paisResidencia').value.trim(),
                            ciudadResidencia: document.getElementById('txt_ciudadResidencia').value.trim(),
                            indicativoPais: document.getElementById('txt_indicativoPais').value.trim(),
                            numeroCelular: document.getElementById('txt_numeroCelular').value.trim(),
                            correoElectronico: document.getElementById('txt_correoElectronico').value.trim(),
                            autorizacionDatosPersonales: document.getElementById('autorizacionDatosPersonales').checked ? 'Si' : 'No'
                        };

                        let enviado = false; // Bandera para saber si ya se envió correctamente

                        // Función para intentar enviar el formulario
                        const enviarFormulario = async () => {
                            if (enviado) return; // Si ya se envió, no hacer nada

                            try {
                                const response = await fetch("/widget/chat/formularioInicial", {
                                    method: "POST",
                                    headers: {
                                        "Content-Type": "application/json",
                                        "origin": window.location.origin
                                    },
                                    body: JSON.stringify({ idChatWeb, camposFormulario })
                                });

                                // Verificar si la respuesta es un error 429
                                if (response.status === 429) {
                                    const errorData = await response.json();

                                    // OCULTAR INMEDIATAMENTE EL FORMULARIO AL DETECTAR ERROR 429
                                    const contentFormTexto = document.getElementById('contentFormTexto');
                                    contentFormTexto.classList.add('hide');
                                    //console.log('🚨 Formulario ocultado INMEDIATAMENTE por error 429 (vigilancia)');

                                    manejarError429HTTP(errorData);
                                    return { status: 429, message: 'Límite de API excedido' };
                                }

                                const resultFormulario = await response.json();
                                if (resultFormulario.status === 200) {
                                    enviado = true; // Marcar como enviado
                                    clearInterval(reintentoInterval); // <-- ¡DETENER EL INTERVALO AQUÍ!

                                    // Ocultar el formulario
                                    document.getElementById('content_form').classList.add('hide');

                                    // Llamar a la función para listar mensajes no leídos
                                    const resultListar = await listarMensajeNoLeido();

                                    // Solo hacer scroll si hay mensajes nuevos
                                    if (resultListar && resultListar.mensajesNuevos) {
                                        await desplazarScrollVentana();
                                        await desplazarScrollConversacion();
                                    }

                                    // NO habilitar el formulario todavía
                                    // El formulario se habilitará automáticamente cuando aparezca el mensaje "datos-diligenciados"
                                    // en procesarMensajes() después de que el ChatBot responda
                                    const contentFormTexto = document.getElementById('contentFormTexto');
                                    contentFormTexto.classList.add('hide');
                                } else if (resultFormulario.status === 429) {
                                    // DETENER EL INTERVALO SI HAY ERROR 429 (Rate Limit)
                                    // No reintentar porque el servidor está limitando intencionalmente
                                    clearInterval(reintentoInterval);
                                    //console.log('🚫 Intervalo de reintento detenido por error 429 (Rate Limit - formulario)');
                                } else {
                                    // Actualizar bandera
                                    enviado = false;

                                    // Habilitar el botón
                                    btn_Continuar.disabled = false;

                                    const resultListar = await listarMensajeNoLeido();
                                    // Solo hacer scroll si hay mensajes nuevos
                                    if (resultListar && resultListar.mensajesNuevos) {
                                        await desplazarScrollVentana();
                                        await desplazarScrollConversacion();
                                    }
                                    console.log('❌ Error en v1/assets/js/widget/chat.js → btn_Continuar.enviarFormulario ', resultFormulario);
                                }
                            } catch (error) {
                                // Puedes mostrar un mensaje de error si quieres, pero el reintento seguirá
                                console.warn('❌ Error al enviar el formulario, reintentando en 30 segundos...', error);
                            }
                        };

                        // Enviar el formulario la primera vez inmediatamente
                        await enviarFormulario();

                        // Iniciar el reintento cada 30 segundos si no se ha enviado con éxito
                        // Solo reintenta en errores técnicos (500, 502, 503, etc.), NO en 429 (Rate Limit)
                        reintentoInterval = setInterval(enviarFormulario, 30000);
                    } catch (error) {
                        console.log('❌ Error en v1/assets/js/widget/chat.js → btn_Continuar.enviarFormulario ', error);
                    }
                });
            }
        }
    });
});

// Iniciar la observación del DOM solo si no está ya observando
if (!observadorFormulario._isObserving) {
    document.addEventListener('DOMContentLoaded', () => {
        observadorFormulario.observe(document.body, {
            childList: true,
            subtree: true
        });
        observadorFormulario._isObserving = true;
    });
}

// ! FUNCIONES AUXILIARES
// * OBTENER INFORMACIÓN DEL WIDGET CHAT WEB
async function obtenerInfoWidgetChatWeb() {
    return new Promise((resolve) => {
        const handler = async (event) => {
            // Solo aceptar mensajes de inicialización con los campos esperados
            // (evita resolver con mensajes como {type:'ocultarPreload'} u otros eventos cruzados).
            const data = event && event.data ? event.data : null;
            const accion = data && typeof data.chatWeb === 'string' ? data.chatWeb : '';
            const id = data && typeof data.idWidgetChatWeb === 'string' ? data.idWidgetChatWeb : '';

            const accionValida = accion === 'Crear' || accion === 'Minimizar';
            const idValido = !!(id && id.trim() !== '');

            if (!accionValida || !idValido) return;

            chatWeb = accion;
            idChatWeb = id;

            // Evitar leaks: solo necesitamos el primer init válido
            window.removeEventListener('message', handler);

            // Unirse al chat via Socket.IO y sincronizar
            if (socket && socket.connected && idChatWeb) {
                socket.emit('joinChat', { chatId: idChatWeb });
                // Sincronizar después de unirse
                setTimeout(() => {
                    sincronizarChatInicial();
                }, 500);
            }

            resolve();
        };

        window.addEventListener("message", handler);
    });
}

// * DESHABILITAR FORMULARIO DE MENSAJE
function deshabilitarFormularioMensaje() {
    const txtMensaje = document.getElementById('txt_mensaje');
    const contentFormTexto = document.getElementById('contentFormTexto');
    const btnEnviar = document.getElementById('btnEnviar');
    if (txtMensaje) {
        txtMensaje.value = '';
        txtMensaje.readOnly = true;
        txtMensaje.blur();
    }
    if (contentFormTexto) {
        contentFormTexto.classList.add('hide');
    }
    if (btnEnviar) {
        btnEnviar.disabled = true;
        btnEnviar.style.opacity = '0.6';
        btnEnviar.style.cursor = 'not-allowed';
    }
}

// * MARCAR CHAT COMO FINALIZADO
function marcarChatComoFinalizado() {
    chatFinalizado = true;
    deshabilitarFormularioMensaje();
    eliminarTypingIndicator();
    enviandoMensaje = false;
    detenerVigilanciaInactividad();
    
    // Detener watchdog de contentFormTexto
    detenerWatchdogContentFormTexto();
    
    // OCULTAR PERMANENTEMENTE EL FORMULARIO DE TEXTO Y ADJUNTOS
    const contentFormTexto = document.getElementById('contentFormTexto');
    const contentAdjuntos = document.getElementById('contentAdjuntos');
    
    if (contentFormTexto) {
        contentFormTexto.classList.add('hide');
        // Prevenir que cualquier otra función lo muestre
        contentFormTexto.style.display = 'none';
    }
    
    if (contentAdjuntos) {
        contentAdjuntos.classList.add('hide');
        // Prevenir que cualquier otra función lo muestre
        contentAdjuntos.style.display = 'none';
    }
    
    // Polling eliminado - usando WebSockets
}

// * LIMPIAR Y ENFOCAR TEXTAREA
function limpiarYEnfocarTextarea(debeEnfocar = true) {
    const contentFormTexto = document.getElementById('contentFormTexto');
    // REGLA CRÍTICA: Antes de "datos diligenciados" / "saludoUsuario",
    // el formulario de texto NO debe mostrarse ni habilitarse por ningún motivo.
    const puedeUsarChat = verificarOpcionesServiciosMostradas();
    if (!puedeUsarChat) {
        if (contentFormTexto) contentFormTexto.classList.add('hide');
        const txt = document.getElementById('txt_mensaje');
        if (txt) txt.readOnly = true;
        deshabilitarBotonEnviar();
        return;
    }

    if (debeEnfocar && contentFormTexto) {
        contentFormTexto.classList.remove('hide');
    }
    const txtMensaje = document.getElementById('txt_mensaje');
    if (txtMensaje) {
        txtMensaje.readOnly = false;
        txtMensaje.value = '';
        txtMensaje.style.height = 'auto';
        if (window.M && M.textareaAutoResize) {
            M.textareaAutoResize(txtMensaje);
        }
        if (debeEnfocar) {
            setTimeout(() => {
                txtMensaje.focus();
                // Llevar el cursor al final
                const longitud = txtMensaje.value.length;
                if (typeof txtMensaje.setSelectionRange === 'function') {
                    txtMensaje.setSelectionRange(longitud, longitud);
                }
            }, 200);
        }
    }
}

// Bloquear el input al cargar hasta que el formulario inicial sea diligenciado
document.addEventListener('DOMContentLoaded', () => {
    try {
        if (!verificarOpcionesServiciosMostradas()) {
            const contentFormTexto = document.getElementById('contentFormTexto');
            if (contentFormTexto) contentFormTexto.classList.add('hide');
            const txt = document.getElementById('txt_mensaje');
            if (txt) txt.readOnly = true;
            deshabilitarBotonEnviar();
        }
    } catch (e) { }
});

// * MOSTRAR INDICADOR DE ESCRIBIENDO
// `force=true` se usa cuando estamos esperando una respuesta externa y
// el último mensaje visible puede seguir siendo del ChatBot por temas de timing (ACK vs render).
function mostrarTypingIndicator(force = false) {
    // console.log('🔄 Intentando mostrar typing indicator...');

    // VERIFICAR SI HAY ERROR 429 ACTIVO - NO MOSTRAR TYPING SI LO HAY
    const hayError429Activo = document.querySelector('.mensaje-error-429');
    if (hayError429Activo) {
        // console.log('⏸️ Error 429 activo, no se muestra typing indicator');
        return;
    }

    // CRÍTICO: NO mostrar typing indicator si el ÚLTIMO mensaje es del ChatBot
    // PERO: Si hay un typing indicator ya visible, permitir mantenerlo (puede ser que el mensaje del usuario aún no se haya renderizado)
    const conversacionDivCheck = document.getElementById('conversacion');
    if (conversacionDivCheck) {
        const todosLosMensajes = conversacionDivCheck.querySelectorAll('.mensaje-enviado.mensaje-mostrado, .mensaje-recibido.mensaje-mostrado');
        if (todosLosMensajes.length > 0) {
            const ultimoMensaje = todosLosMensajes[todosLosMensajes.length - 1];
            const esUltimoMensajeDelChatBot = ultimoMensaje && ultimoMensaje.classList.contains('mensaje-enviado');
            if (esUltimoMensajeDelChatBot && !typingIndicatorVisible && !force) {
                // Si el último mensaje es del ChatBot Y no hay typing indicator visible, no mostrar uno nuevo
                // (pero si ya hay uno visible, permitir mantenerlo porque puede ser que el mensaje del usuario aún no se haya renderizado)
                // console.log('⏸️ El último mensaje es del ChatBot y no hay typing visible, NO se muestra typing indicator');
                return;
            } else if (esUltimoMensajeDelChatBot && typingIndicatorVisible) {
                // Si el último mensaje es del ChatBot pero hay typing visible, eliminarlo
                const typingIndicator = document.getElementById('typing-indicator');
                if (typingIndicator) {
                    typingIndicator.remove();
                    typingIndicatorVisible = false;

                    // EJECUTAR SCROLL INMEDIATAMENTE para mostrar el mensaje del ChatBot
                    setTimeout(() => {
                        desplazarScrollConversacion();
                        desplazarScrollVentana();
                    }, 50);
                }
                // console.log('🗑️ Eliminando typing indicator - último mensaje es del ChatBot');
                return;
            }
        }
    }

    // Solo mostrar typing indicator DESPUÉS de que aparezca "datos-diligenciados" o "saludoUsuario"
    // (después del formulario inicial)
    const datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();
    if (!datosDiligenciadosPresente && !force) {
        // console.log('⏸️ Aún no aparece "datos-diligenciados" o "saludoUsuario", no se muestra typing indicator');
        return;
    }

    // Verificar si ya existe un typing indicator
    const existingIndicator = document.getElementById('typing-indicator');
    if (existingIndicator) {
        // console.log('🔄 Typing indicator ya existe, no se crea otro');
        return; // Ya existe, no crear otro
    }

    // Mostrar typing indicator siempre que se llame (sin condiciones restrictivas)
    // console.log('✅ Creando y mostrando typing indicator...');

    // Crear el elemento del typing indicator
    const typingDiv = document.createElement('div');
    typingDiv.id = 'typing-indicator';
    typingDiv.className = 'typing-indicator';

    // Crear el contenedor de los puntos
    const dotsDiv = document.createElement('div');
    dotsDiv.className = 'typing-dots';

    // Crear los tres puntos
    for (let i = 0; i < 3; i++) {
        const dot = document.createElement('span');
        dotsDiv.appendChild(dot);
    }

    typingDiv.appendChild(dotsDiv);

    // Agregar al contenedor de conversación
    const conversacionDiv = document.getElementById('conversacion');
    conversacionDiv.appendChild(typingDiv);

    typingIndicatorVisible = true;

    // console.log('🔄 Typing indicator creado y agregado al DOM');

    // Hacer scroll al final para mostrar el indicador
    desplazarScrollConversacion();
}

// ========================================================================
// UX: ESPERA DE RESPUESTA (SoulChat/Agente) + AVISO “EN COLA”
// ========================================================================
function insertarMensajeSistema({ id, className, html }) {
    const conversacionDiv = document.getElementById('conversacion');
    if (!conversacionDiv) return;

    if (id) {
        const existente = document.getElementById(id);
        if (existente) return;
    }

    const mensajeDiv = document.createElement('div');
    if (id) mensajeDiv.id = id;
    mensajeDiv.className = className || 'mensaje-sistema';

    const textoDiv = document.createElement('div');
    textoDiv.className = 'texto';
    textoDiv.innerHTML = html;

    mensajeDiv.appendChild(textoDiv);
    conversacionDiv.appendChild(mensajeDiv);

    setTimeout(() => {
        desplazarScrollConversacion();
        desplazarScrollVentana();
    }, 50);
}

function iniciarEsperaRespuestaExterna() {
    if (chatFinalizado) return;
    esperandoRespuestaExterna = true;

    // Mantener el usuario “en espera”: mostrar typing y evitar inactividad.
    // Forzar por posibles carreras (ACK antes de render del mensaje del usuario)
    mostrarTypingIndicator(true);
    // Reintento suave por si el DOM aún no estaba listo
    setTimeout(() => {
        if (esperandoRespuestaExterna && !document.getElementById('typing-indicator')) {
            mostrarTypingIndicator(true);
        }
    }, 250);
}

function finalizarEsperaRespuestaExterna() {
    esperandoRespuestaExterna = false;
    if (esperaExternaAvisoTimeout) {
        clearTimeout(esperaExternaAvisoTimeout);
        esperaExternaAvisoTimeout = null;
    }
    // No removemos el mensaje “gestionando solicitud” para evitar parpadeos.
}

// * FUNCIÓN AUXILIAR PARA DETERMINAR SI CONTENTFORMTEXTO DEBERÍA ESTAR VISIBLE
// Retorna true si debería estar visible, false en caso contrario
function deberiaEstarVisibleContentFormTexto() {
    // NO mostrar formulario si el chat está finalizado
    if (chatFinalizado) {
        return false;
    }
    
    // Verificar si el formulario está oculto permanentemente (por "Fin Chat")
    const contentFormTexto = document.getElementById('contentFormTexto');
    if (contentFormTexto && contentFormTexto.style.display === 'none') {
        // Si está oculto permanentemente, NO intentar mostrarlo
        return false;
    }

    const datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();
    if (!datosDiligenciadosPresente) {
        return false; // Aún no aparece "datos-diligenciados" o "saludoUsuario"
    }

    // Verificar condiciones que impiden mostrar el formulario
    const hayError429Activo = document.querySelector('.mensaje-error-429');
    const hayFinChat = document.querySelector('.mensaje-fin-chat');
    const typingIndicator = document.getElementById('typing-indicator');

    if (hayError429Activo || hayFinChat || typingIndicator) {
        return false; // No mostrar formulario si hay error 429, fin de chat o typing indicator visible
    }

    // Verificar si el último mensaje es de tipo "Error API" o "Fin Chat"
    const conversacionDivCheck = document.getElementById('conversacion');
    if (conversacionDivCheck) {
        const todosLosMensajes = conversacionDivCheck.querySelectorAll('.mensaje-enviado.mensaje-mostrado, .mensaje-recibido.mensaje-mostrado');
        if (todosLosMensajes.length > 0) {
            const ultimoMensaje = todosLosMensajes[todosLosMensajes.length - 1];
            const tipoUltimoMensaje = ultimoMensaje.getAttribute('data-tipo-mensaje');
            if (tipoUltimoMensaje === 'Error API' || tipoUltimoMensaje === 'Fin Chat') {
                return false; // No mostrar formulario si el último mensaje es de tipo "Error API" o "Fin Chat"
            }
        }
    }

    // Verificar el último mensaje en el DOM
    const conversacionDiv = document.getElementById('conversacion');
    if (conversacionDiv) {
        const todosLosMensajes = conversacionDiv.querySelectorAll('.mensaje-enviado.mensaje-mostrado, .mensaje-recibido.mensaje-mostrado');
        if (todosLosMensajes.length > 0) {
            const ultimoMensaje = todosLosMensajes[todosLosMensajes.length - 1];
            const esUltimoMensajeDelChatBot = ultimoMensaje && ultimoMensaje.classList.contains('mensaje-enviado');

            // Si el último mensaje es del ChatBot, el formulario debería estar visible
            // PERO NO si es de tipo "Fin Chat" o "Error API"
            if (esUltimoMensajeDelChatBot) {
                // Verificar el tipo del último mensaje
                const tipoUltimoMensaje = ultimoMensaje.getAttribute('data-tipo-mensaje');
                const esMensajeErrorAPI = tipoUltimoMensaje === 'Error API';
                const esMensajeFinChat = tipoUltimoMensaje === 'Fin Chat';

                // NO mostrar formulario si el último mensaje es de tipo "Error API" o "Fin Chat"
                if (!esMensajeErrorAPI && !esMensajeFinChat) {
                    return true;
                }
            }
        }
    }
    
    return false;
}

// * FUNCIÓN CENTRALIZADA PARA ASEGURAR QUE EL FORMULARIO ESTÉ VISIBLE
// Esta función tiene prioridad y se asegura de mostrar el formulario cuando corresponde
// Retorna true si debería estar visible, false en caso contrario
function asegurarFormularioVisible(forceShow = false) {
    const deberiaVisible = deberiaEstarVisibleContentFormTexto();
    
    if (deberiaVisible || forceShow) {
        const contentFormTexto = document.getElementById('contentFormTexto');
        if (contentFormTexto && contentFormTexto.classList.contains('hide')) {
            contentFormTexto.classList.remove('hide');
            limpiarYEnfocarTextarea();
            habilitarBotonEnviar();
            desplazarScrollConversacion();
            //console.log('✅ Formulario mostrado por asegurarFormularioVisible()');
        }
    }
    
    return deberiaVisible;
}

// * ELIMINAR INDICADOR DE ESCRIBIENDO
function eliminarTypingIndicator() {
    const typingIndicator = document.getElementById('typing-indicator');
    let fueEliminado = false;
    if (typingIndicator) {
        typingIndicator.remove();
        typingIndicatorVisible = false;
        fueEliminado = true;
        //console.log('🗑️ Typing indicator eliminado');

        // EJECUTAR SCROLL INMEDIATAMENTE cuando se elimina el typing indicator
        // para asegurar que el usuario vea el mensaje recién mostrado
        setTimeout(() => {
            desplazarScrollConversacion();
            desplazarScrollVentana();
        }, 50);
    } else {
        // Si no existe el elemento, asegurar que la variable esté en false
        typingIndicatorVisible = false;
    }

    // NO intentar mostrar el formulario si el chat está finalizado
    if (chatFinalizado) {
        return;
    }

    // Usar la función centralizada para asegurar que el formulario esté visible
    setTimeout(() => {
        asegurarFormularioVisible();
    }, 100);
}

// ! ================================================================================================================================================
// ! SISTEMA DE OBSERVABILIDAD Y WATCHDOG PARA CONTENTFORMTEXTO
// ! ================================================================================================================================================

// * WATCHDOG: Monitorea continuamente el estado de contentFormTexto y lo corrige si es necesario
function watchdogContentFormTexto() {
    const contentFormTexto = document.getElementById('contentFormTexto');
    if (!contentFormTexto) {
        return; // El elemento aún no existe en el DOM
    }
    
    const estaOculto = contentFormTexto.classList.contains('hide');
    const deberiaEstarVisible = deberiaEstarVisibleContentFormTexto();
    
    // Detectar cambios de estado
    const estadoActual = {
        oculto: estaOculto,
        deberiaVisible: deberiaEstarVisible,
        timestamp: Date.now()
    };
    
    // Si el estado cambió desde la última verificación, registrar el cambio
    if (ultimoEstadoContentFormTexto && 
        (ultimoEstadoContentFormTexto.oculto !== estadoActual.oculto || 
         ultimoEstadoContentFormTexto.deberiaVisible !== estadoActual.deberiaVisible)) {
        
        if (debugContentFormTexto) {
            // console.log('🔄 [Watchdog ContentFormTexto] Cambio de estado detectado:', {
            //     anterior: ultimoEstadoContentFormTexto,
            //     actual: estadoActual
            // });
        }
    }
    
    // CORRECCIÓN: Si contentFormTexto debería estar visible pero está oculto, corregirlo
    if (deberiaEstarVisible && estaOculto) {
        contadorCorreccionesContentFormTexto++;
        if (debugContentFormTexto) {
            // console.warn(`⚠️ [Watchdog ContentFormTexto] CORRECCIÓN #${contadorCorreccionesContentFormTexto}: contentFormTexto debería estar visible pero está oculto. Corrigiendo...`);
        }
        
        // Intentar corregir con forceShow
        asegurarFormularioVisible(true);
        
        // Verificar si la corrección funcionó
        setTimeout(() => {
            const sigueOculto = contentFormTexto.classList.contains('hide');
            if (sigueOculto) {
                // console.error(`❌ [Watchdog ContentFormTexto] La corrección #${contadorCorreccionesContentFormTexto} no funcionó. contentFormTexto sigue oculto.`);
                // Intentar una corrección más agresiva
                contentFormTexto.classList.remove('hide');
                if (contentFormTexto.style.display === 'none') {
                    contentFormTexto.style.display = '';
                }
                limpiarYEnfocarTextarea();
                habilitarBotonEnviar();
            } else {
                if (debugContentFormTexto) {
                    // console.log(`✅ [Watchdog ContentFormTexto] Corrección #${contadorCorreccionesContentFormTexto} exitosa. contentFormTexto ahora visible.`);
                }
            }
        }, 100);
    }
    
    // CORRECCIÓN: Si contentFormTexto NO debería estar visible pero está visible, corregirlo
    if (!deberiaEstarVisible && !estaOculto) {
        if (debugContentFormTexto) {
            // console.log('🔍 [Watchdog ContentFormTexto] contentFormTexto visible pero no debería estarlo. Ocultando...');
        }
        contentFormTexto.classList.add('hide');
    }
    
    // Guardar el estado actual para la próxima verificación
    ultimoEstadoContentFormTexto = estadoActual;
}

// * INICIAR WATCHDOG DE CONTENTFORMTEXTO
function iniciarWatchdogContentFormTexto() {
    // Detener cualquier watchdog anterior
    if (watchdogContentFormTextoInterval) {
        clearInterval(watchdogContentFormTextoInterval);
    }
    
    // Solo iniciar si ya apareció "datos-diligenciados" o "saludoUsuario"
    if (!verificarOpcionesServiciosMostradas()) {
        // Esperar a que aparezca el formulario inicial
        const verificarFormularioInterval = setInterval(() => {
            if (verificarOpcionesServiciosMostradas()) {
                clearInterval(verificarFormularioInterval);
                // Iniciar el watchdog después de que aparezca el formulario
                watchdogContentFormTextoInterval = setInterval(watchdogContentFormTexto, 200); // Verificar cada 200ms
                if (debugContentFormTexto) {
                    // console.log('✅ [Watchdog ContentFormTexto] Sistema de observabilidad iniciado (verificación cada 200ms)');
                }
            }
        }, 1000);
    } else {
        // Ya está disponible, iniciar inmediatamente
        watchdogContentFormTextoInterval = setInterval(watchdogContentFormTexto, 200); // Verificar cada 200ms
        if (debugContentFormTexto) {
            // console.log('✅ [Watchdog ContentFormTexto] Sistema de observabilidad iniciado inmediatamente (verificación cada 200ms)');
        }
    }
}

// * DETENER WATCHDOG DE CONTENTFORMTEXTO
function detenerWatchdogContentFormTexto() {
    if (watchdogContentFormTextoInterval) {
        clearInterval(watchdogContentFormTextoInterval);
        watchdogContentFormTextoInterval = null;
        if (debugContentFormTexto) {
            // console.log('🛑 [Watchdog ContentFormTexto] Sistema de observabilidad detenido');
        }
    }
}

// * MANEJAR ERROR 429 (Límite de API excedido)
function manejarError429(mensajes) {
    // Buscar el mensaje de error 429
    const mensajeError = mensajes.find(mensaje => mensaje.ESTADO === 'Error API' && mensaje.CONTENIDO.includes('status":429'));

    if (mensajeError) {
        try {
            // Parsear el JSON del error
            const errorData = JSON.parse(mensajeError.CONTENIDO);
            const retryAfter = errorData.retryAfter * 60; // Convertir minutos a segundos
            const minutos = Math.round(retryAfter / 60);

            // NO aplicar fondo negro, solo ocultar el textarea
            const contentFormTexto = document.getElementById('contentFormTexto');
            contentFormTexto.classList.add('hide');

            // Limpiar cualquier typing indicator activo
            eliminarTypingIndicator();

            // Mostrar mensaje amigable en la conversación
            mostrarMensajeError429(retryAfter, minutos);

            // Configurar temporizador para reactivar el chat
            setTimeout(() => {
                reactivarChatDespuesDeError429();
            }, retryAfter * 1000); // Convertir segundos a milisegundos

            //console.log(`🚫 Error 429 detectado. Chat se reactivará en ${retryAfter} segundos (${minutos} minutos)`);

        } catch (error) {
            console.error('❌ Error al parsear el mensaje de error 429:', error);
        }
    }
}

// * MOSTRAR MENSAJE AMIGABLE DE ERROR 429
function mostrarMensajeError429(retryAfter, minutos, errorData) {
    //console.log('📝 Creando mensaje de error 429 con retryAfter:', retryAfter);

    const conversacionDiv = document.getElementById('conversacion');

    // Crear mensaje amigable
    const mensajeDiv = document.createElement('div');
    mensajeDiv.className = 'mensaje-error-429';

    const textoDiv = document.createElement('div');
    textoDiv.className = 'texto';
    textoDiv.innerHTML = `
        <div class="remitente">Sistema</div>
        <p><strong>⚠️ ${errorData.message || 'Límite de consultas excedido'}</strong></p>
        <p>El chat se reactivará automáticamente en <strong>${retryAfter} segundos</strong>.</p>
        <p><small>Tiempo restante: <span id="countdown-429">${retryAfter}</span> segundos</small></p>
    `;

    mensajeDiv.appendChild(textoDiv);
    conversacionDiv.appendChild(mensajeDiv);

    //console.log('✅ Mensaje de error 429 agregado al DOM');

    // Hacer scroll para mostrar el mensaje
    desplazarScrollConversacion();

    // Iniciar countdown después de un pequeño delay para asegurar que el DOM se actualice
    setTimeout(() => {
        //console.log('🚀 Iniciando countdown después del delay');
        iniciarCountdown429(retryAfter);
        // Inhabilitar el elmento contentFormTexto con la clase hide
        const contentFormTexto = document.getElementById('contentFormTexto');
        contentFormTexto.classList.add('hide');
        //console.log('🚨 Formulario ocultado INMEDIATAMENTE por mostrarMensajeError429');
    }, 100);
}

// * INICIAR COUNTDOWN PARA ERROR 429
function iniciarCountdown429(segundos) {
    //console.log('⏱️ Iniciando countdown con:', segundos, 'segundos');

    // LIMPIAR CUALQUIER COUNTDOWN ANTERIOR
    if (countdown429Interval) {
        //console.log('🗑️ Limpiando countdown anterior');
        clearInterval(countdown429Interval);
        countdown429Interval = null;
    }

    const countdownElement = document.getElementById('countdown-429');
    //console.log('🔍 Elemento countdown encontrado:', countdownElement);

    if (!countdownElement) {
        //console.log('❌ No se encontró el elemento countdown-429');
        return;
    }

    let tiempoRestante = segundos;
    //console.log('🎯 Countdown iniciado con', tiempoRestante, 'segundos');

    countdown429Interval = setInterval(() => {
        tiempoRestante--;
        //console.log('⏰ Tiempo restante:', tiempoRestante);

        if (countdownElement) {
            countdownElement.textContent = tiempoRestante;
        }

        if (tiempoRestante <= 0) {
            //console.log('⏰ Countdown terminado');
            clearInterval(countdown429Interval);
            countdown429Interval = null;
            // El mensaje se actualizará cuando se reactive el chat
        }
    }, 1000);
}

// * REACTIVAR CHAT DESPUÉS DE ERROR 429
function reactivarChatDespuesDeError429() {
    // LIMPIAR COUNTDOWN SI ESTÁ ACTIVO
    if (countdown429Interval) {
        //console.log('🗑️ Limpiando countdown al reactivar chat');
        clearInterval(countdown429Interval);
        countdown429Interval = null;
    }

    // ELIMINAR EL MENSAJE DE ERROR CUANDO SE REACTIVE EL CHAT
    const mensajeErrorAnterior = document.querySelector('.mensaje-error-429');
    if (mensajeErrorAnterior) {
        mensajeErrorAnterior.remove();
        //console.log('🗑️ Mensaje de error 429 eliminado al reactivar chat');
    }

    // LIBERAR EL FLAG DE ENVÍO CUANDO SE REACTIVE EL CHAT
    enviandoMensaje = false;
    //console.log('🔄 Flag enviandoMensaje liberado al reactivar chat');

    // LIMPIAR CUALQUIER REINTENTO ACTIVO AL REACTIVAR EL CHAT
    if (reintentoInterval) {
        clearInterval(reintentoInterval);
        reintentoInterval = null;
        //console.log('🛑 Reintentos limpiados al reactivar chat');
    }

    // REACTIVAR EL FORMULARIO DESPUÉS DEL ERROR 429
    // Solo si ya apareció el mensaje "datos-diligenciados"
    if (verificarOpcionesServiciosMostradas()) {
        limpiarYEnfocarTextarea();
        //console.log('👁️ Formulario reactivado después del error 429');
    }

    // Limpiar cualquier typing indicator que pueda estar activo
    eliminarTypingIndicator();

    //console.log('✅ Chat reactivado completamente después del error 429');
}

// * FUNCIÓN ELIMINADA - YA NO SE NECESITA MOSTRAR MENSAJE DE REACTIVACIÓN
// Solo se reactiva el formulario mostrando contentFormTexto

// * MANEJAR ERROR 429 DESDE PETICIONES HTTP
function manejarError429HTTP(errorData) {
    //console.log('🚫 manejarError429HTTP llamado con:', errorData);

    // Usar el retryAfter del backend (ya viene en minutos)
    // Asegurar que retryAfter sea un número válido
    const retryAfterMinutes = errorData.retryAfter || 1; // Default a 1 minuto si no viene
    const retryAfter = retryAfterMinutes * 60; // Convertir minutos a segundos
    const minutos = Math.round(retryAfter / 60);

    //console.log('⏰ RetryAfter del backend:', retryAfterMinutes, 'minutos →', retryAfter, 'segundos');

    // LIMPIAR COUNTDOWN ANTERIOR SI EXISTE
    if (countdown429Interval) {
        //console.log('🗑️ Limpiando countdown anterior');
        clearInterval(countdown429Interval);
        countdown429Interval = null;
    }

    // ELIMINAR MENSAJE DE ERROR 429 ANTERIOR SI EXISTE
    const mensajeErrorAnterior = document.querySelector('.mensaje-error-429');
    if (mensajeErrorAnterior) {
        mensajeErrorAnterior.remove();
        //console.log('🗑️ Mensaje de error 429 anterior eliminado');
    }

    // OCULTAR FORMULARIO VISUALMENTE CUANDO HAY ERROR 429
    const contentFormTexto = document.getElementById('contentFormTexto');
    contentFormTexto.classList.add('hide');
    //console.log('🚨 Formulario ocultado INMEDIATAMENTE por error 429 (vigilancia)');

    // Limpiar cualquier typing indicator activo
    eliminarTypingIndicator();

    // Mostrar mensaje amigable en la conversación
    mostrarMensajeError429(retryAfter, minutos, errorData);

    // Configurar temporizador para reactivar el chat
    // Usar el tiempo exacto del servidor para sincronización
    setTimeout(() => {
        reactivarChatDespuesDeError429();
    }, retryAfter * 1000); // Convertir segundos a milisegundos

    //console.log('⏰ Frontend: Reactivación programada en', retryAfter, 'segundos');
    //console.log(`🚫 Error 429 HTTP detectado. Chat se reactivará en ${retryAfter} segundos (${minutos} minutos)`);
}

// * MANEJAR ERROR 429 GLOBAL (SOLO VISUAL)
function manejarError429Global(retryAfter) {
    const minutos = Math.round(retryAfter / 60);

    // LIMPIAR COUNTDOWN ANTERIOR SI EXISTE
    if (countdown429Interval) {
        //console.log('🗑️ Limpiando countdown anterior (global)');
        clearInterval(countdown429Interval);
        countdown429Interval = null;
    }

    // ELIMINAR MENSAJE DE ERROR 429 ANTERIOR SI EXISTE
    const mensajeErrorAnterior = document.querySelector('.mensaje-error-429');
    if (mensajeErrorAnterior) {
        mensajeErrorAnterior.remove();
        //console.log('🗑️ Mensaje de error 429 anterior eliminado (global)');
    }

    // OCULTAR FORMULARIO VISUALMENTE CUANDO HAY ERROR 429
    const contentFormTexto = document.getElementById('contentFormTexto');
    contentFormTexto.classList.add('hide');
    //console.log('� Formulario ocultado INMEDIATAMENTE por error 429 (global)');

    // Limpiar cualquier typing indicator activo
    eliminarTypingIndicator();

    // Mostrar mensaje amigable en la conversación
    mostrarMensajeError429(retryAfter, minutos, { message: 'Límite de consultas excedido' });

    // Configurar temporizador para reactivar el chat
    setTimeout(() => {
        reactivarChatDespuesDeError429();
    }, retryAfter * 1000); // Convertir segundos a milisegundos

    //console.log(`🚫 Error 429 Global detectado. Chat se reactivará en ${retryAfter} segundos (${minutos} minutos)`);
}

// * FUNCIONES HELPER PARA CONTROL DE ESTADO DEL BOTÓN
function deshabilitarBotonEnviar() {
    const btnEnviar = document.getElementById('btnEnviar');
    if (btnEnviar) {
        btnEnviar.disabled = true;
        btnEnviar.style.opacity = '0.6';
        btnEnviar.style.cursor = 'not-allowed';
        // Cambiar el texto del botón para indicar que está enviando
        const textoOriginal = btnEnviar.innerHTML;
        btnEnviar.setAttribute('data-texto-original', textoOriginal);
        btnEnviar.innerHTML = 'Enviando...';
    }
}

function habilitarBotonEnviar() {
    const btnEnviar = document.getElementById('btnEnviar');
    if (btnEnviar) {
        btnEnviar.disabled = false;
        btnEnviar.style.opacity = '1';
        btnEnviar.style.cursor = 'pointer';
        // Restaurar el texto original del botón
        const textoOriginal = btnEnviar.getAttribute('data-texto-original');
        if (textoOriginal) {
            btnEnviar.innerHTML = textoOriginal;
            btnEnviar.removeAttribute('data-texto-original');
        }
    }
}

// * MOSTRAR INDICADOR DE CARGA
function mostrarIndicadorCarga() {
    const conversacionDiv = document.getElementById('conversacion');
    if (conversacionDiv && !document.getElementById('indicador-carga')) {
        const indicadorDiv = document.createElement('div');
        indicadorDiv.id = 'indicador-carga';
        indicadorDiv.className = 'indicador-carga';
        indicadorDiv.innerHTML = `
            <div class="carga-spinner">
                <div class="spinner"></div>
                <span>Iniciando chat...</span>
            </div>
        `;
        conversacionDiv.appendChild(indicadorDiv);

        // Hacer scroll para mostrar el indicador
        setTimeout(() => {
            desplazarScrollConversacion();
        }, 10);
    }
}

// * OCULTAR INDICADOR DE CARGA
function ocultarIndicadorCarga() {
    const indicador = document.getElementById('indicador-carga');
    if (indicador) {
        indicador.remove();
    }

    // También ocultar la capa de preload cuando se oculta el indicador de carga
    ocultarCapaPreload();
}

// * OCULTAR CAPA DE PRELOAD
function ocultarCapaPreload() {
    // Intentar ocultar desde el iframe
    const preloadLayer = document.getElementById('preload-layer');
    if (preloadLayer) {
        preloadLayer.style.display = 'none';
    }

    // También intentar ocultar desde el parent window (chatWeb.js)
    try {
        if (window.parent && window.parent.WidgetChatAPI && window.parent.WidgetChatAPI.ocultarPreload) {
            window.parent.WidgetChatAPI.ocultarPreload();
        }
    } catch (error) {
        // Si hay error de same-origin, continuar sin problemas
        // console.log('No se pudo acceder al parent window para ocultar preload');
    }

    // Enviar mensaje al parent para ocultar el preload
    try {
        if (window.parent) {
            window.parent.postMessage({
                type: 'ocultarPreload'
            }, '*');
        }
    } catch (error) {
        console.log('❌ Error enviando mensaje para ocultar preload:', error);
    }
}

// * LIMPIAR CONTENIDO ANTERIOR
function limpiarContenidoAnterior() {
    // Limpiar la conversación
    const conversacionDiv = document.getElementById('conversacion');
    if (conversacionDiv) {
        conversacionDiv.innerHTML = '';
    }

    // Limpiar el campo de mensaje
    const txtMensaje = document.getElementById('txt_mensaje');
    if (txtMensaje) {
        txtMensaje.value = '';
        txtMensaje.style.height = 'auto';
        if (window.M && M.textareaAutoResize) {
            M.textareaAutoResize(txtMensaje);
        }
    }

    // Limpiar el registro de mensajes renderizados
    renderedMessageIds.clear();

    // Limpiar cualquier typing indicator activo
    eliminarTypingIndicator();

    // Limpiar cualquier error 429 activo
    const mensajeError429 = document.querySelector('.mensaje-error-429');
    if (mensajeError429) {
        mensajeError429.remove();
    }

    // Resetear variables globales
    typingIndicatorVisible = false;
    enviandoMensaje = false;
    error429Manejado = false;
    chatFinalizado = false;

    // Detener refresco de mensajes
    // Polling eliminado - usando WebSockets

    // Limpiar intervalos activos
    if (countdown429Interval) {
        clearInterval(countdown429Interval);
        countdown429Interval = null;
    }

    if (reintentoInterval) {
        clearInterval(reintentoInterval);
        reintentoInterval = null;
    }
}

// * AGREGAR ETIQUETAS DE REMITENTE A MENSAJES EXISTENTES
function agregarEtiquetasRemitente() {
    // Buscar todos los mensajes existentes
    const mensajesRecibidos = document.querySelectorAll('.mensaje-recibido');
    const mensajesEnviados = document.querySelectorAll('.mensaje-enviado');

    // Agregar etiqueta "Usuario" a mensajes recibidos
    mensajesRecibidos.forEach(mensaje => {
        // Verificar si ya tiene etiqueta
        if (!mensaje.querySelector('.remitente')) {
            const remitente = document.createElement('div');
            remitente.className = 'remitente';
            remitente.textContent = 'Usuario';

            // Insertar al inicio del contenido del mensaje
            const texto = mensaje.querySelector('.texto');
            if (texto) {
                texto.insertBefore(remitente, texto.firstChild);
            }
        }
    });

    // Agregar etiqueta "ChatBot" a mensajes enviados
    mensajesEnviados.forEach(mensaje => {
        // Verificar si ya tiene etiqueta
        if (!mensaje.querySelector('.remitente')) {
            const remitente = document.createElement('div');
            remitente.className = 'remitente';
            remitente.textContent = 'ChatBot';

            // Insertar al inicio del contenido del mensaje
            const texto = mensaje.querySelector('.texto');
            if (texto) {
                texto.insertBefore(remitente, texto.firstChild);
            }
        }
    });
}

// * ENVIAR MENSAJE - FUNCIÓN PRINCIPAL
// mensajeOverride: opcional. Si se provee (reintentos), se usa este texto y NUNCA se lee del textarea.
async function enviarMensaje(mensajeOverride) {
    const txtMensaje = document.getElementById('txt_mensaje');
    const raw = mensajeOverride !== undefined && mensajeOverride !== null
        ? String(mensajeOverride)
        : (txtMensaje && txtMensaje.value) ? txtMensaje.value : '';
    let mensaje = raw.replace(/\n/g, '<br/>');
    mensaje = mensaje.replace(/<br\/>$/, '');

    if (!mensaje || mensaje.trim() === '' || mensaje === '<br/>') {
        return { status: 400, message: 'El mensaje está vacío' };
    }

    try {
        // Verificar que socket esté conectado
        if (!socket || !socket.connected) {
            console.error('❌ Socket.IO no está conectado. Intentando reconectar...');
            // Intentar reconectar
            if (socket) {
                socket.connect();
            }
            return { status: 500, message: 'Socket no conectado. Reconectando...' };
        }

        // Usar Socket.IO para enviar mensaje en tiempo real
        // Reiniciar contador de inactividad cuando el usuario envía un mensaje
        if (vigilanciaActiva || verificarOpcionesServiciosMostradas()) {
            const tiempoAnterior = Math.floor(tiempoInactividad / 60);
            ultimaActividad = Date.now();
            tiempoInactividad = 0;
            umbralesNotificados = [];
            ultimoUmbralAlcanzado = 0; // Reiniciar el último umbral alcanzado
            
            if (tiempoAnterior > 0) {
                // console.log(`🔄 Mensaje enviado. Reiniciando contador de inactividad (anterior: ${tiempoAnterior} minutos)`);
            }
        }

        // Generar ID del mensaje del cliente para correlación y reintentos
        const clientMessageId = `c_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

        // Enviar con ACK del servidor para saber si realmente se persistió en BD
        const ack = await new Promise((resolve) => {
            let settled = false;
            const timeoutMs = 25000; // evita quedarse esperando indefinidamente
            const t = setTimeout(() => {
                if (settled) return;
                settled = true;
                resolve({ status: 504, message: 'Timeout esperando confirmación del servidor', clientMessageId });
            }, timeoutMs);

            socket.emit('sendMessage', { chatId: idChatWeb, contenido: mensaje, clientMessageId }, (serverAck) => {
                if (settled) return;
                settled = true;
                clearTimeout(t);
                resolve(serverAck || { status: 200, clientMessageId });
            });
        });

        // Si el backend respondió con rate limit, delegar el manejo visual existente
        if (ack && ack.status === 429) {
            manejarError429HTTP({ message: ack.message, retryAfter: ack.retryAfter });
            return { status: 429, message: ack.message || 'Límite de API excedido', retryAfter: ack.retryAfter };
        }

        // Éxito: backend puede enviar status 200 o 'success' (okPayload sobrescribe en socket)
        const esExito = ack && (ack.status === 200 || ack.status === 'success' || ack.status === 202);
        if (ack && !esExito) {
            Swal.fire({
                icon: 'info',
                title: 'Alta concurrencia',
                text: 'En este momento no pudimos procesar tu mensaje. Por favor intenta nuevamente en unos segundos.'
            });
            return { status: ack.status, message: ack.message || 'Alta concurrencia, intenta de nuevo.', retryAfter: ack.retryAfter };
        }

        // Mensaje persistido (200 / 202 / 'success'): desde aquí, lo que falta es la respuesta del bot/servicio externo.
        // Iniciar estado de espera (typing + aviso en cola) y pausar inactividad.
        iniciarEsperaRespuestaExterna();

        // Mostrar typing indicator después de confirmación (evita “bot escribiendo” si falló la persistencia)
        setTimeout(() => {
            const datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();
            if (datosDiligenciadosPresente) {
                const existingIndicator = document.getElementById('typing-indicator');
                if (!existingIndicator) {
                    mostrarTypingIndicator();
                }
            }
        }, 300);

        return { status: 200, message: 'Mensaje enviado', clientMessageId };
    } catch (error) {
        console.log('❌ Error en v1/assets/js/widget/chat.js → enviarMensaje ', error);
        return { status: 500, message: 'Error de conexión' };
    }
}

function esEnvioExitoso(status) {
    return status === 200 || status === 202 || status === 'success';
}

// * LISTAR MENSAJES NO LEÍDOS
async function listarMensajeNoLeido() {
    try {
        // Si Socket.IO está conectado, NO usar polling HTTP.
        // Los mensajes llegan en tiempo real via `newMessage` / `soulChatMessage`.
        if (socket && socket.connected) {
            return { mensajesNuevos: false, skipped: true };
        }
        const response = await fetch('/widget/mensaje/listarNoLeido?idChatWeb=' + idChatWeb, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'origin': window.location.origin
            },
        });

        // Verificar si la respuesta es un error 429
        if (response.status === 429) {
            //console.log('🚫 Error 429 detectado en listarMensajeNoLeido', response);
            const errorData = await response.json();

            // OCULTAR INMEDIATAMENTE EL FORMULARIO AL DETECTAR ERROR 429
            const contentFormTexto = document.getElementById('contentFormTexto');
            contentFormTexto.classList.add('hide');
            //console.log('🚨 Formulario ocultado INMEDIATAMENTE por error 429 (vigilancia)');

            manejarError429HTTP(errorData);
            return { mensajesNuevos: false };
        }

        const result = await response.json();

        // VERIFICAR SI HAY ERROR 429 ACTIVO - SI LO HAY, NO PROCESAR MENSAJES NUEVOS
        const hayError429Activo = document.querySelector('.mensaje-error-429');
        if (hayError429Activo) {
            //console.log('⏸️  Error 429 activo, ignorando mensajes nuevos hasta que se reactive el chat');
            return { mensajesNuevos: false };
        }

        // Contenedor de la conversación
        const conversacionDiv = document.getElementById('conversacion');

        // Mapeo de mensajes
        const mensajes = result.data || [];
        let mensajesNuevos = false; // Flag para detectar si hay mensajes nuevos

        // * SOLUCIÓN: Si no hay mensajes, esperar un poco y reintentar
        if (!mensajes || mensajes.length === 0) {
            //console.log('⚠️ No se encontraron mensajes, esperando y reintentando...');
            await new Promise(resolve => setTimeout(resolve, 200)); // Reducido a 200ms para mejor responsividad

            // Reintentar una vez más
            try {
                const retryResponse = await fetch('/widget/mensaje/listarNoLeido?idChatWeb=' + idChatWeb, {
                    method: 'GET',
                    headers: {
                        'Content-Type': 'application/json',
                        'origin': window.location.origin
                    },
                });

                if (retryResponse.ok) {
                    const retryResult = await retryResponse.json();
                    const retryMensajes = retryResult.data || [];

                    if (retryMensajes.length > 0) {
                        //console.log('✅ Mensajes encontrados en el reintento:', retryMensajes.length);
                        return await procesarMensajes(retryMensajes);
                    }
                }
            } catch (retryError) {
                //console.log('❌ Error en reintento:', retryError);
            }

            //console.log('⚠️ No se encontraron mensajes después del reintento');
            return { mensajesNuevos: false };
        }

        return await procesarMensajes(mensajes);
    } catch (error) {
        console.log('❌ Error en v1/assets/js/widget/chat.js → listarMensajeNoLeido ', error);
        return { mensajesNuevos: false };
    }
}

// * FUNCIÓN AUXILIAR PARA PROCESAR MENSAJES
async function procesarMensajes(mensajes) {
    try {
        // Contenedor de la conversación
        const conversacionDiv = document.getElementById('conversacion');
        let mensajesNuevos = false; // Flag para detectar si hay mensajes nuevos

        // MANEJAR ERROR 429 (Límite de API excedido)
        const hayError429 = mensajes.some(mensaje => mensaje.ESTADO === 'Error API' && mensaje.CONTENIDO.includes('status":429'));
        if (hayError429) {
            manejarError429(mensajes);
            // Si hay error 429, no procesar más mensajes
            return { mensajesNuevos: false };
        }

        // Verificar si ya apareció "datos-diligenciados" o "saludoUsuario" ANTES del loop
        // Esto determina si podemos controlar el typing indicator
        let datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();

        // Usar for...of en lugar de forEach para poder usar await correctamente
        for (const mensaje of mensajes) {
            const contentFormTexto = document.getElementById('contentFormTexto');
            const txtMensaje = document.getElementById('txt_mensaje');
            const conversacionDiv = document.getElementById('conversacion');

            // FILTRAR MENSAJES DE PRUEBA - No mostrar mensajes que contengan texto de prueba
            const contenidoMensaje = mensaje.CONTENIDO || mensaje.msg_contenido || mensaje.contenido || '';
            const contenidoNormalizado = contenidoMensaje.toLowerCase().trim();
            const mensajesPruebaFiltrados = [
                'mensaje de prueba simulando',
                'mensaje de prueba',
                'prueba simulando soul',
                'simulando soul chat'
            ];
            
            const esMensajePrueba = mensajesPruebaFiltrados.some(texto => 
                contenidoNormalizado.includes(texto.toLowerCase())
            );
            
            if (esMensajePrueba) {
                // console.log('🚫 Mensaje de prueba filtrado y no procesado:', contenidoMensaje.substring(0, 50));
                continue; // Saltar este mensaje, no procesarlo
            }

            // VERIFICAR NUEVAMENTE SI HAY ERROR 429 ACTIVO DENTRO DEL LOOP
            const hayError429ActivoEnLoop = document.querySelector('.mensaje-error-429');
            if (hayError429ActivoEnLoop) {
                //console.log('⏸️  Error 429 activo en loop, saltando procesamiento de mensajes');
                break;
            }

            // Si el mensaje es de tipo Formulario
            if (mensaje.TIPO === 'Formulario') {
                contentFormTexto.classList.add('hide');
            }
            // Si el mensaje es de tipo Multimedia
            if (mensaje.TIPO === 'Adjuntos') {
                contentAdjuntos.classList.remove('hide');
            } else {
                contentAdjuntos.classList.add('hide');
            }
            // Si el mensaje es de tipo Error API
            if (mensaje.TIPO === 'Error API') {
                txtMensaje.readOnly = true;
                contentFormTexto.classList.add('hide');
                // NO permitir que se habilite el formulario después (similar a Fin Chat)
                // El formulario permanecerá oculto hasta que se resuelva el error
            }
            // Evitar duplicados visuales: si ya está renderizado, no volver a pintarlo
            const idMensajeActual = mensaje.ID_MENSAJE;
            const yaRenderizado = renderedMessageIds.has(idMensajeActual) ||
                !!conversacionDiv.querySelector(`[data-id-mensaje="${idMensajeActual}"]`);

            // Verificar "datos-diligenciados" o "saludoUsuario" antes de procesar el mensaje
            datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();

            // ELIMINAR TYPING INDICATOR INMEDIATAMENTE cuando se detecta un mensaje del ChatBot
            // Verificar si el mensaje contiene "saludoUsuario" en su contenido (puede estar en el HTML)
            const mensajeContieneSaludoUsuario = mensaje.CONTENIDO && mensaje.CONTENIDO.includes('saludoUsuario');
            const puedeEliminarTyping = datosDiligenciadosPresente || mensajeContieneSaludoUsuario;

            // ELIMINAR TYPING INDICATOR DIRECTAMENTE DEL DOM si es un mensaje del ChatBot
            // Esto es más agresivo y directo, sin depender de la variable typingIndicatorVisible
            if (mensaje.ESTADO === 'Enviado' && puedeEliminarTyping) {
                const typingIndicator = document.getElementById('typing-indicator');
                if (typingIndicator) {
                    typingIndicator.remove();
                    typingIndicatorVisible = false;
                    //console.log('🗑️ Typing indicator eliminado directamente del DOM');

                    // EJECUTAR SCROLL INMEDIATAMENTE para mostrar el mensaje recién recibido
                    setTimeout(() => {
                        desplazarScrollConversacion();
                        desplazarScrollVentana();
                    }, 50);
                }
            }

            if (!yaRenderizado) {
                // Mostrar el mensaje
                const mensajeDiv = document.createElement('div');
                mensajeDiv.className = (mensaje.ESTADO === 'Enviado' ? 'mensaje-enviado' : 'mensaje-recibido') + ' mensaje-mostrado';
                mensajeDiv.setAttribute('data-id-mensaje', idMensajeActual);
                // Agregar atributo para identificar el tipo de mensaje
                if (mensaje.TIPO) {
                    mensajeDiv.setAttribute('data-tipo-mensaje', mensaje.TIPO);
                }

                // Crear el contenido con etiqueta de remitente
                const textoDiv = document.createElement('div');
                textoDiv.className = 'texto';

                // Agregar etiqueta de remitente
                const remitenteDiv = document.createElement('div');
                remitenteDiv.className = 'remitente';
                remitenteDiv.textContent = mensaje.ESTADO === 'Enviado' ? 'ChatBot' : 'Usuario';

                // Agregar contenido del mensaje
                textoDiv.appendChild(remitenteDiv);
                textoDiv.innerHTML += mensaje.CONTENIDO;

                mensajeDiv.appendChild(textoDiv);
                conversacionDiv.appendChild(mensajeDiv);

                // Registrar el ID para futuras verificaciones
                renderedMessageIds.add(idMensajeActual);

                // Marcar que se agregó un mensaje nuevo
                mensajesNuevos = true;

                // EJECUTAR SCROLL INMEDIATAMENTE cuando se renderiza un mensaje del ChatBot
                // para asegurar que el usuario vea el mensaje recién mostrado
                if (mensaje.ESTADO === 'Enviado') {
                    setTimeout(() => {
                        desplazarScrollConversacion();
                        desplazarScrollVentana();
                    }, 50);
                }

                // DESPUÉS de renderizar, verificar nuevamente "datos-diligenciados" o "saludoUsuario"
                // porque puede estar en el contenido que acabamos de renderizar
                datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();

                // ELIMINAR TYPING INDICATOR DIRECTAMENTE DEL DOM si es un mensaje del ChatBot
                // Esto es una verificación de seguridad por si no se eliminó antes
                if (mensaje.ESTADO === 'Enviado' && datosDiligenciadosPresente) {
                    const typingIndicator = document.getElementById('typing-indicator');
                    if (typingIndicator) {
                        typingIndicator.remove();
                        typingIndicatorVisible = false;
                        //console.log('🗑️ Typing indicator eliminado después de renderizar');

                        // EJECUTAR SCROLL INMEDIATAMENTE para mostrar el mensaje recién renderizado
                        setTimeout(() => {
                            desplazarScrollConversacion();
                            desplazarScrollVentana();
                        }, 50);
                    }

                    // Si el mensaje es de tipo Fin Chat, marcar el chat como finalizado
                    if (mensaje.TIPO === 'Fin Chat') {
                        marcarChatComoFinalizado();
                        // OCULTAR PERMANENTEMENTE FORMULARIO Y ADJUNTOS cuando se detecta "Fin Chat"
                        const contentFormTextoFinChat = document.getElementById('contentFormTexto');
                        const contentAdjuntosFinChat = document.getElementById('contentAdjuntos');
                        
                        if (contentFormTextoFinChat) {
                            contentFormTextoFinChat.classList.add('hide');
                            contentFormTextoFinChat.style.display = 'none';
                        }
                        
                        if (contentAdjuntosFinChat) {
                            contentAdjuntosFinChat.classList.add('hide');
                            contentAdjuntosFinChat.style.display = 'none';
                        }
                        
                        // NO continuar procesando otros mensajes después de "Fin Chat"
                        // El chat está finalizado y el formulario debe permanecer oculto
                        return;
                    } else if (mensaje.TIPO === 'Error API') {
                        // Si el mensaje es de tipo Error API, NO mostrar el formulario
                        // Similar a Fin Chat, pero sin marcar el chat como finalizado
                        // (el error puede ser temporal y resolverse después)
                        contentFormTexto.classList.add('hide');
                        txtMensaje.readOnly = true;
                        // NO llamar a asegurarFormularioVisible() ni eliminarTypingIndicator()
                        // para evitar que se reactive el formulario
                    } else {
                        // NO mostrar formulario si el chat está finalizado (por mensaje "Fin Chat" anterior)
                        if (!chatFinalizado) {
                            // MOSTRAR FORMULARIO si el mensaje NO es de tipo "Formulario" o "Error API"
                            // Esto asegura que después de cualquier respuesta normal del ChatBot, el usuario pueda responder
                            if (mensaje.TIPO !== 'Formulario' && mensaje.TIPO !== 'Error API') {
                                // Usar la función centralizada para asegurar que el formulario esté visible
                                setTimeout(() => {
                                    asegurarFormularioVisible();
                                }, 100);
                            }

                            // Llamar a eliminarTypingIndicator para reactivar el formulario (si aplica)
                            eliminarTypingIndicator();
                        }
                    }
                }
            }

            // NOTA: No marcamos mensajes como leídos desde el frontend.
            // Regla de negocio: los mensajes se persisten como "Leido" en el backend.
        }

        // Verificar si ya apareció el mensaje "datos-diligenciados" o "saludoUsuario" DESPUÉS de renderizar todos los mensajes
        // Esto es importante porque el mensaje puede estar en el contenido renderizado
        const datosDiligenciadosPresenteFinal = verificarOpcionesServiciosMostradas();

        // Verificar si hay mensajes del ChatBot después de renderizar
        const hayMensajeEnviado = mensajes.some(mensaje => mensaje.ESTADO === 'Enviado');

        // CONDICIÓN: Eliminar typing indicator cuando responda el ChatBot (si aún está visible)
        // Solo si ya apareció "datos-diligenciados" o "saludoUsuario" (después del formulario inicial)
        // También verificar si algún mensaje contiene "saludoUsuario" en su contenido
        const algunMensajeContieneSaludoUsuario = mensajes.some(mensaje =>
            mensaje.CONTENIDO && mensaje.CONTENIDO.includes('saludoUsuario')
        );
        const puedeEliminarTypingFinal = datosDiligenciadosPresenteFinal || algunMensajeContieneSaludoUsuario;

        // ELIMINAR TYPING INDICATOR DIRECTAMENTE DEL DOM si hay mensaje del ChatBot
        // Esto es una verificación final de seguridad
        if (hayMensajeEnviado && puedeEliminarTypingFinal) {
            const typingIndicator = document.getElementById('typing-indicator');
            if (typingIndicator) {
                typingIndicator.remove();
                typingIndicatorVisible = false;
                //console.log('🗑️ Typing indicator eliminado en verificación final');

                // EJECUTAR SCROLL INMEDIATAMENTE para mostrar el mensaje recién recibido
                setTimeout(() => {
                    desplazarScrollConversacion();
                    desplazarScrollVentana();
                }, 50);
            }
            // Llamar a eliminarTypingIndicator para reactivar el formulario
            eliminarTypingIndicator();
        }

        // Asegurar que el formulario esté visible si hay mensaje del ChatBot y no hay typing indicator
        if (!typingIndicatorVisible && hayMensajeEnviado && datosDiligenciadosPresenteFinal) {
            setTimeout(() => {
                asegurarFormularioVisible();
            }, 200);
        }

        // MOSTRAR TYPING INDICATOR DESPUÉS DE PROCESAR TODOS LOS MENSAJES
        // Solo si hay mensajes del usuario y no hay mensajes del ChatBot después Y NO hay error 429 activo
        // Y solo si ya apareció el mensaje "datos-diligenciados"
        const hayMensajeRecibido = mensajes.some(mensaje => mensaje.ESTADO === 'Recibido');
        const hayError429ActivoFinal = document.querySelector('.mensaje-error-429');

        // console.log('🔍 Verificando condiciones para mostrar typing:', {
        //     hayMensajeRecibido,
        //     hayMensajeEnviado,
        //     typingIndicatorVisible,
        //     hayError429ActivoFinal: !!hayError429ActivoFinal,
        //     datosDiligenciadosPresenteFinal
        // });

        // Control del typing indicator y formulario SOLO DESPUÉS de "datos-diligenciados" o "saludoUsuario"
        if (datosDiligenciadosPresenteFinal) {
            // PRIMERO: SIEMPRE eliminar typing indicator si el ÚLTIMO mensaje es del ChatBot
            // Esto es CRÍTICO - debe hacerse ANTES de cualquier otra lógica
            // Verificar tanto en el array de mensajes como en el DOM (último mensaje)
            const conversacionDiv = document.getElementById('conversacion');
            let esUltimoMensajeDelChatBot = false;
            if (conversacionDiv) {
                const todosLosMensajes = conversacionDiv.querySelectorAll('.mensaje-enviado.mensaje-mostrado, .mensaje-recibido.mensaje-mostrado');
                if (todosLosMensajes.length > 0) {
                    const ultimoMensaje = todosLosMensajes[todosLosMensajes.length - 1];
                    esUltimoMensajeDelChatBot = ultimoMensaje && ultimoMensaje.classList.contains('mensaje-enviado');
                }
            }

            if (hayMensajeEnviado || esUltimoMensajeDelChatBot) {
                const typingIndicator = document.getElementById('typing-indicator');
                if (typingIndicator) {
                    typingIndicator.remove();
                    typingIndicatorVisible = false;
                    //console.log('🗑️ Typing indicator ELIMINADO FORZOSAMENTE - último mensaje es del ChatBot');

                    // EJECUTAR SCROLL INMEDIATAMENTE para mostrar el mensaje del ChatBot
                    setTimeout(() => {
                        desplazarScrollConversacion();
                        desplazarScrollVentana();
                    }, 50);
                }
                // Reactivar el formulario inmediatamente cuando el último mensaje es del ChatBot
                setTimeout(() => {
                    asegurarFormularioVisible();
                }, 100);
            }

            // MANTENER TYPING INDICATOR si ya está visible y no hay respuesta del ChatBot
            if (typingIndicatorVisible && !hayMensajeEnviado && !hayError429ActivoFinal) {
                //console.log('🔄 Manteniendo typing indicator - esperando respuesta del ChatBot');
                const contentFormTexto = document.getElementById('contentFormTexto');
                contentFormTexto.classList.add('hide');
            }
            // MOSTRAR TYPING INDICATOR solo si:
            // 1. Hay mensaje del usuario sin respuesta
            // 2. No está visible
            // 3. No hay error 429 activo
            // 4. NO hay mensaje del ChatBot (IMPORTANTE - esto previene mostrar typing después de respuesta)
            // 5. NO hay mensaje del ChatBot visible en el DOM (verificación adicional)
            // 6. Ya apareció el mensaje "datos-diligenciados" o "saludoUsuario" (IMPORTANTE)
            else if (hayMensajeRecibido && !hayMensajeEnviado && !typingIndicatorVisible && !hayError429ActivoFinal) {
                // Verificación adicional: NO mostrar typing si el ÚLTIMO mensaje es del ChatBot
                const conversacionDivCheck = document.getElementById('conversacion');
                let esUltimoMensajeDelChatBotCheck = false;
                if (conversacionDivCheck) {
                    const todosLosMensajes = conversacionDivCheck.querySelectorAll('.mensaje-enviado.mensaje-mostrado, .mensaje-recibido.mensaje-mostrado');
                    if (todosLosMensajes.length > 0) {
                        const ultimoMensaje = todosLosMensajes[todosLosMensajes.length - 1];
                        esUltimoMensajeDelChatBotCheck = ultimoMensaje && ultimoMensaje.classList.contains('mensaje-enviado');
                    }
                }
                if (!esUltimoMensajeDelChatBotCheck) {
                    //console.log('✅ Mostrando typing indicator después de listar mensajes');
                    mostrarTypingIndicator();
                    // Ocultar el formulario cuando se muestra el typing indicator
                    const contentFormTexto = document.getElementById('contentFormTexto');
                    contentFormTexto.classList.add('hide');
                } else {
                    // Si el último mensaje es del ChatBot, eliminar typing indicator
                    const typingIndicator = document.getElementById('typing-indicator');
                    if (typingIndicator) {
                        typingIndicator.remove();
                        typingIndicatorVisible = false;

                        // EJECUTAR SCROLL INMEDIATAMENTE para mostrar el mensaje del ChatBot
                        setTimeout(() => {
                            desplazarScrollConversacion();
                            desplazarScrollVentana();
                        }, 50);
                    }
                }
            }

            // Si ya apareció "datos-diligenciados" o "saludoUsuario" y el último mensaje es del ChatBot, habilitar formulario
            // Esto asegura que cuando el ChatBot responde, se habilite el formulario
            if ((hayMensajeEnviado || esUltimoMensajeDelChatBot) && !typingIndicatorVisible && !hayError429ActivoFinal) {
                // Habilitar el formulario inmediatamente cuando el ChatBot responde
                setTimeout(() => {
                    asegurarFormularioVisible();
                }, 150);
            }
            // Si no hay mensajes del usuario pendientes y no hay typing, también habilitar formulario
            else if (!hayMensajeRecibido && !typingIndicatorVisible && !hayError429ActivoFinal) {
                setTimeout(() => {
                    asegurarFormularioVisible();
                }, 0);
            }
        }
        // Si aún no aparece "datos-diligenciados" o "saludoUsuario", no hacer nada con el typing
        // (el formulario inicial sigue activo)

        // VERIFICACIÓN FINAL CRÍTICA: SIEMPRE mostrar el formulario si el último mensaje es del ChatBot
        // Esto asegura que el formulario se muestre incluso después de múltiples interacciones
        // Esta verificación se ejecuta SIEMPRE, sin importar si hay mensajes nuevos o no
        const datosDiligenciadosPresenteFinalCheck = verificarOpcionesServiciosMostradas();
        if (datosDiligenciadosPresenteFinalCheck) {
            // Verificar el tipo del último mensaje del ChatBot en el array
            let ultimoMensajeChatBotEnArray = null;
            for (let i = mensajes.length - 1; i >= 0; i--) {
                if (mensajes[i].ESTADO === 'Enviado') {
                    ultimoMensajeChatBotEnArray = mensajes[i];
                    break;
                }
            }

            // Si hay un mensaje del ChatBot y es de tipo normal, asegurar que el formulario esté visible
            if (ultimoMensajeChatBotEnArray) {
                const esMensajeNormal = ultimoMensajeChatBotEnArray.TIPO !== 'Fin Chat' &&
                    ultimoMensajeChatBotEnArray.TIPO !== 'Formulario' &&
                    ultimoMensajeChatBotEnArray.TIPO !== 'Error API';

                if (esMensajeNormal) {
                    // Usar múltiples timeouts para asegurar que se ejecute
                    setTimeout(() => {
                        asegurarFormularioVisible();
                    }, 200);

                    // Verificación adicional con más delay por si acaso
                    setTimeout(() => {
                        asegurarFormularioVisible();
                    }, 500);

                    // Verificación final con aún más delay para casos extremos
                    setTimeout(() => {
                        asegurarFormularioVisible();
                    }, 1000);
                }
            } else {
                // Si no hay mensaje del ChatBot en el array, verificar en el DOM
                setTimeout(() => {
                    asegurarFormularioVisible();
                }, 300);
            }
        }

        // Ocultar la capa de preload cuando se procesen mensajes
        if (mensajesNuevos) {
            ocultarCapaPreload();
        }

        // Retornar si hubo mensajes nuevos
        return { mensajesNuevos };
    } catch (error) {
        console.log('❌ Error en v1/assets/js/widget/chat.js → procesarMensajes ', error);
        return { mensajesNuevos: false };
    }
}

// * FUNCIÓN PARA DESPLAZAR EL SCROLL DE LA VENTANA
async function desplazarScrollVentana() {
    // Esperar un momento mínimo para asegurarse de que el DOM se haya actualizado
    await new Promise(resolve => setTimeout(resolve, 50)); // Reducido a 50ms
    // Desplazar el body hacia abajo
    window.scrollTo(0, document.body.scrollHeight);
}

// * FUNCIÓN PARA DESPLAZAR EL SCROLL DE LA CONVERSACIÓN
async function desplazarScrollConversacion() {
    // Esperar un momento mínimo para asegurarse de que el DOM se haya actualizado
    await new Promise(resolve => setTimeout(resolve, 50)); // Reducido a 50ms
    // Desplazar el scroll de la conversación
    const conversacionDiv = document.getElementById('conversacion');
    conversacionDiv.scrollTop = conversacionDiv.scrollHeight;
}

// * FUNCION PARA LISTAR LA CONVERSACION COMPLETA
async function listarConversacion() {
    try {
        // Evitar requests inválidos (400) si aún no tenemos idChatWeb
        if (!idChatWeb || idChatWeb.trim() === '') return;
        const response = await fetch('/widget/mensaje/listarConversacion?idChatWeb=' + idChatWeb, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'origin': window.location.origin
            },
        });
        let result = null;
        try {
            result = await response.json();
        } catch (e) {
            result = null;
        }

        // Si el backend está en 503, no dejar pantalla “en blanco”.
        // En escenarios de chat ya creado, el aviso al usuario se maneja dentro del chat (no cerrando el widget).
        if (response.status === 503 || (result && result.status === 503)) {
            try { ocultarCapaPreload(); } catch (e) { }
            return;
        }

        if (result.status === 200) {
            const mensajes = result.data;
            const conversacionDiv = document.getElementById('conversacion');
            conversacionDiv.innerHTML = ''; // Limpiar el contenedor
            // Reiniciar registro local al reconstruir la conversación completa
            renderedMessageIds.clear();

            mensajes.forEach(mensaje => {
                const mensajeDiv = document.createElement('div');
                mensajeDiv.className = (mensaje.ESTADO === 'Enviado' ? 'mensaje-enviado' : 'mensaje-recibido') + ' mensaje-mostrado';
                if (mensaje.ID_MENSAJE) {
                    mensajeDiv.setAttribute('data-id-mensaje', mensaje.ID_MENSAJE);
                    renderedMessageIds.add(mensaje.ID_MENSAJE);
                }
                // Agregar atributo para identificar el tipo de mensaje
                if (mensaje.TIPO) {
                    mensajeDiv.setAttribute('data-tipo-mensaje', mensaje.TIPO);
                }

                // Crear el contenido con etiqueta de remitente
                const textoDiv = document.createElement('div');
                textoDiv.className = 'texto';

                // Agregar etiqueta de remitente
                const remitenteDiv = document.createElement('div');
                remitenteDiv.className = 'remitente';
                remitenteDiv.textContent = mensaje.ESTADO === 'Enviado' ? 'ChatBot' : 'Usuario';

                // Agregar contenido del mensaje
                textoDiv.appendChild(remitenteDiv);
                textoDiv.innerHTML += mensaje.CONTENIDO;

                mensajeDiv.appendChild(textoDiv);
                conversacionDiv.appendChild(mensajeDiv);
            });

            // Marcar mensajes no leídos como leídos después de mostrarlos
            // Marcar TODOS los mensajes mostrados (tanto del bot "Enviado" como del usuario "Recibido")
            // NOTA: No marcamos mensajes como leídos desde el frontend al cargar conversación.
            // Regla de negocio: los mensajes se persisten como "Leido" en el backend.

            // Ocultar la capa de preload cuando se muestre la conversación
            ocultarCapaPreload();
        }
    } catch (error) {
        console.log('❌ Error en v1/assets/js/widget/chat.js → listarConversacion ', error);
    }
}

// ! FUNCIÓN PARA VERIFICAR SI EL FORMULARIO HA SIDO DILIGENCIADO
function verificarOpcionesServiciosMostradas() {
    // Activar vigilancia solo cuando los datos diligenciados o el saludoUsuario estén presentes
    // Esto indica que el formulario fue enviado y procesado correctamente
    const datosDiligenciados = document.querySelector('.datos-diligenciados');
    const saludoUsuario = document.querySelector('.saludoUsuario');
    return !!(datosDiligenciados || saludoUsuario);
}

// ! FUNCIÓN PARA ACTUALIZAR ÚLTIMA ACTIVIDAD (SOLO ACTIVIDAD REAL DEL USUARIO)
function actualizarUltimaActividad() {
    // Reiniciar si la vigilancia está activa o si ya está el saludo mostrado (ciclo válido)
    if (vigilanciaActiva || verificarOpcionesServiciosMostradas()) {
        // Implementar debounce para evitar múltiples llamadas seguidas
        clearTimeout(debounceTimeout);

        debounceTimeout = setTimeout(() => {
            // SIEMPRE resetear cuando hay actividad real del usuario
            // Esto reinicia completamente el contador de inactividad
            const tiempoAnterior = Math.floor(tiempoInactividad / 60);
            ultimaActividad = Date.now();
            tiempoInactividad = 0;
            umbralesNotificados = [];
            ultimoUmbralAlcanzado = 0; // Reiniciar el último umbral alcanzado
            
            if (tiempoAnterior > 0) {
                // console.log(`🔄 Actividad detectada. Reiniciando contador de inactividad (anterior: ${tiempoAnterior} minutos)`);
            }
        }, 100); // Esperar 100ms antes de procesar la actividad
    }
}

// ! AGREGAR EVENTOS DE ACTIVIDAD REAL DEL USUARIO
// Eventos frecuentes (con debounce)
eventosFrecuentes.forEach(evento => {
    document.addEventListener(evento, actualizarUltimaActividad);
});

// Eventos ocasionales (sin debounce - respuesta inmediata)
eventosOcasionales.forEach(evento => {
    document.addEventListener(evento, () => {
        if (vigilanciaActiva || verificarOpcionesServiciosMostradas()) {
            // Reiniciar completamente el contador de inactividad
            const tiempoAnterior = Math.floor(tiempoInactividad / 60);
            ultimaActividad = Date.now();
            tiempoInactividad = 0;
            umbralesNotificados = [];
            ultimoUmbralAlcanzado = 0; // Reiniciar el último umbral alcanzado
            
            if (tiempoAnterior > 0) {
                // console.log(`🔄 Actividad detectada (${evento}). Reiniciando contador de inactividad (anterior: ${tiempoAnterior} minutos)`);
            }
        }
    });
});

// * FUNCION PARA VIGILAR LA INACTIVIDAD DEL CHAT (Optimizada con WebSockets)
async function vigilarInactividad() {
    if (!vigilanciaActiva && !verificarOpcionesServiciosMostradas()) return;
    if (!idChatWeb) return;
    // Si estamos esperando respuesta del servicio externo, NO disparar inactividad.
    // (El usuario ya respondió y está esperando, no debe cerrarse por inactividad en este periodo.)
    if (esperandoRespuestaExterna) {
        ultimaActividad = Date.now();
        tiempoInactividad = 0;
        return;
    }

    const tiempoActual = Date.now();
    tiempoInactividad = Math.floor((tiempoActual - ultimaActividad) / 1000);
    const tiempoInactividadMinutos = Math.floor(tiempoInactividad / 60);

    // --- VALIDACIÓN CRÍTICA: Solo disparar inactividad si el último mensaje es del bot (Enviado) ---
    // Y que NO sea de tipo: Fin Chat, Error API, Formulario
    // Si el último mensaje es del usuario (Recibido), significa que el usuario acaba de escribir
    // y está esperando respuesta del bot, por lo que NO debe activarse la inactividad
    try {
        const response = await fetch(`/widget/mensaje/ultimoMensaje?idChatWeb=${idChatWeb}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (response.ok) {
            const data = await response.json();
            const ultimoMensaje = data.data;
            
            // Si existe un último mensaje y es de tipo "Recibido" (del usuario), NO activar inactividad
            if (ultimoMensaje && ultimoMensaje.ESTADO && ultimoMensaje.ESTADO.toLowerCase() === 'recibido') {
                // El último mensaje es del usuario, no activar inactividad
                return; // Salir sin disparar alertas
            }
            
            // Si el último mensaje es del bot pero es de tipo no válido, NO activar inactividad
            if (ultimoMensaje && ultimoMensaje.ESTADO && ultimoMensaje.ESTADO.toLowerCase() === 'enviado') {
                const tipoMensaje = (ultimoMensaje.TIPO || '').toLowerCase();
                const tiposExcluidos = ['fin chat', 'error api', 'formulario'];
                
                if (tiposExcluidos.includes(tipoMensaje)) {
                    // El último mensaje del bot es de un tipo que no debe activar inactividad
                    return; // Salir sin disparar alertas
                }
            }
            
            // Si no hay mensajes o el último mensaje es del bot válido (Enviado y tipo válido), continuar con la lógica de inactividad
        }
    } catch (error) {
        console.warn('❌ Error al verificar último mensaje, continuando con vigilancia de inactividad:', error);
        // En caso de error, continuar con la lógica normal (no bloquear por un error de verificación)
    }
    // --- FIN VALIDACIÓN ---

    // --- Notificar solo una vez por umbral cuando se CRUZA el umbral EXACTO ---
    // Flujo EXACTO según requerimientos:
    // 1. Esperar 2 minutos exactos (120 segundos) → Alerta de 2 minutos
    // 2. Esperar 1 minuto más (60 segundos adicionales) → Alerta de 3 minutos (total: 180 segundos)
    // 3. Esperar 1 minuto más (60 segundos adicionales) → Alerta de 4 minutos (total: 240 segundos)
    // 4. Esperar 1 minuto más (60 segundos adicionales) → Alerta de 5 minutos y cierre (total: 300 segundos)
    // IMPORTANTE: Solo se dispara DESPUÉS de que el bot haya enviado un mensaje válido y el usuario no haya respondido
    // IMPORTANTE: Si la inactividad es continua, se muestran las alertas secuencialmente. Si se interrumpe, se reinicia completamente.
    
    // Convertir tiempo a segundos para verificación exacta
    const tiempoInactividadSegundos = tiempoInactividad;
    
    // Definir umbrales en segundos exactos (ordenados secuencialmente)
    const umbralesSegundos = [
        { minutos: 2, segundos: 120 },  // 2 minutos exactos = 120 segundos
        { minutos: 3, segundos: 180 },  // 3 minutos exactos = 180 segundos (2 min + 1 min)
        { minutos: 4, segundos: 240 },  // 4 minutos exactos = 240 segundos (3 min + 1 min)
        { minutos: 5, segundos: 300 }    // 5 minutos exactos = 300 segundos (4 min + 1 min)
    ];
    
    let dispararAlerta = false;
    let umbralActual = null;
    
    // Verificar si se cruzó exactamente el SIGUIENTE umbral pendiente
    // El intervalo se ejecuta cada 10 segundos, así que verificamos si estamos en el rango del umbral
    // (umbral <= tiempoActual < umbral + 10) para asegurar que solo se dispare una vez
    // IMPORTANTE: Solo verificamos el SIGUIENTE umbral que debería dispararse (el que sigue al último alcanzado)
    for (let i = 0; i < umbralesSegundos.length; i++) {
        const umbral = umbralesSegundos[i];
        const umbralMinutos = umbral.minutos;
        const umbralSegundos = umbral.segundos;
        
        // Solo verificar el siguiente umbral que debería dispararse
        // Si ultimoUmbralAlcanzado es 0, el siguiente es 2 minutos
        // Si ultimoUmbralAlcanzado es 2, el siguiente es 3 minutos
        // Si ultimoUmbralAlcanzado es 3, el siguiente es 4 minutos
        // Si ultimoUmbralAlcanzado es 4, el siguiente es 5 minutos
        const esSiguienteUmbral = (ultimoUmbralAlcanzado === 0 && umbralMinutos === 2) ||
                                   (ultimoUmbralAlcanzado === 2 && umbralMinutos === 3) ||
                                   (ultimoUmbralAlcanzado === 3 && umbralMinutos === 4) ||
                                   (ultimoUmbralAlcanzado === 4 && umbralMinutos === 5);
        
        if (!esSiguienteUmbral) {
            continue; // Saltar umbrales que no son el siguiente en la secuencia
        }
        
        // Verificar si el tiempo ya alcanzó o pasó este umbral
        // Si el tiempo está en el rango del umbral (umbral <= tiempo < umbral + 10), disparar inmediatamente
        // Si el tiempo ya pasó el umbral pero aún no se ha notificado (por ejemplo, si el intervalo se saltó),
        // también disparar para asegurar que no se pierda ninguna alerta
        const estaEnRangoUmbral = tiempoInactividadSegundos >= umbralSegundos && 
                                   tiempoInactividadSegundos < (umbralSegundos + 10);
        const yaPasoUmbralPeroNoNotificado = tiempoInactividadSegundos >= umbralSegundos && 
                                              !umbralesNotificados.includes(umbralMinutos);
        
        if (estaEnRangoUmbral || yaPasoUmbralPeroNoNotificado) {
            // Se acaba de cruzar este umbral exacto o ya pasó pero no se había notificado
            umbralActual = umbralMinutos;
            ultimoUmbralAlcanzado = umbralMinutos;
            if (!umbralesNotificados.includes(umbralMinutos)) {
                umbralesNotificados.push(umbralMinutos);
            }
            dispararAlerta = true;
            
            // console.log(`⏰ Inactividad detectada: se cruzó el umbral de ${umbralMinutos} minutos (${tiempoInactividadSegundos} segundos transcurridos). Umbrales notificados:`, umbralesNotificados);
            break; // Solo procesar un umbral a la vez
        }
    }
    // --- FIN ---

    // Si hay que disparar alerta y tenemos socket conectado, notificar via WebSocket
    // El backend se encargará de procesar la alerta y emitir el evento correspondiente
    if (dispararAlerta && socket && socket.connected) {
        // Notificar al backend via HTTP (el backend emitirá el evento WebSocket)
        // Mantenemos HTTP aquí porque el backend necesita hacer validaciones y crear mensajes
        try {
            const response = await fetch('/widget/mensaje/vigilaInactividadChat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    idChatWeb,
                    tiempoInactividad: umbralActual !== null ? umbralActual : tiempoInactividadMinutos,
                    dispararAlerta,
                }),
            });

            // Verificar si la respuesta es un error 429
            if (response.status === 429) {
                const errorData = await response.json();
                const contentFormTexto = document.getElementById('contentFormTexto');
                if (contentFormTexto) {
                    contentFormTexto.classList.add('hide');
                }
                manejarError429HTTP(errorData);
                return;
            }

            // El backend emitirá el evento inactivityAlert via WebSocket
            // que será recibido por el listener correspondiente
        } catch (error) {
            console.error('❌ Error en vigilarInactividad:', error);
        }
    } else if (dispararAlerta && (!socket || !socket.connected)) {
        // Fallback a HTTP si WebSocket no está disponible
        try {
            const response = await fetch('/widget/mensaje/vigilaInactividadChat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    idChatWeb,
                    tiempoInactividad: umbralActual !== null ? umbralActual : tiempoInactividadMinutos,
                    dispararAlerta,
                }),
            });

            if (response.status === 429) {
                const errorData = await response.json();
                const contentFormTexto = document.getElementById('contentFormTexto');
                if (contentFormTexto) {
                    contentFormTexto.classList.add('hide');
                }
                manejarError429HTTP(errorData);
            }
        } catch (error) {
            console.error('❌ Error en vigilarInactividad (fallback):', error);
        }
    }
}

function iniciarVigilanciaInactividad() {
    if (inactividadInterval) clearInterval(inactividadInterval);
    // Solo iniciar la vigilancia si ya se mostraron las opciones del flujo
    if (verificarOpcionesServiciosMostradas()) {
        vigilanciaActiva = true;
        // Al iniciar un ciclo, reiniciar contadores y umbrales
        ultimaActividad = Date.now();
        tiempoInactividad = 0;
        umbralesNotificados = [];
        ultimoUmbralAlcanzado = 0; // Reiniciar el último umbral alcanzado
        inactividadInterval = setInterval(vigilarInactividad, 10000); // Vigilar cada 10 segundos
    }
}

function detenerVigilanciaInactividad() {
    if (inactividadInterval) clearInterval(inactividadInterval);
    vigilanciaActiva = false;
}

// * FUNCIONES DE SINCRONIZACIÓN INICIAL (solo cuando se conecta o reconecta)
async function sincronizarChatInicial() {
    if (!idChatWeb || !socket || !socket.connected) {
        // console.warn('⚠️ No se puede sincronizar: chat o socket no disponible');
        return;
    }

    try {
        // console.log('🔄 Sincronizando chat inicial...', idChatWeb);
        
        // Obtener historial del chat
        socket.emit('getChatHistory', { 
            chatId: idChatWeb, 
            limit: 15, 
            offset: 0 
        });

        // Obtener estado del chat
        socket.emit('getChatStatus', { chatId: idChatWeb });

        ultimaSincronizacion = Date.now();
        // console.log('✅ Sincronización inicial completada');
    } catch (error) {
        console.error('❌ Error en sincronizarChatInicial:', error);
    }
}

// Llamar a iniciarVigilanciaInactividad cuando se inicie el chat
document.addEventListener('DOMContentLoaded', () => {
    // Verificar el estado del formulario cada 5 segundos hasta que sea enviado
    const verificarFormularioInterval = setInterval(() => {
        if (verificarOpcionesServiciosMostradas()) {
            clearInterval(verificarFormularioInterval);
            iniciarVigilanciaInactividad();
        }
    }, 5000);
});

// Detener la vigilancia cuando el cliente envíe un mensaje
document.addEventListener('DOMContentLoaded', () => {
    const txtMensaje = document.getElementById('txt_mensaje');

    // También reiniciar cuando el usuario escriba en el campo de mensaje
    if (txtMensaje) {
        txtMensaje.addEventListener('input', () => {
            if (vigilanciaActiva || verificarOpcionesServiciosMostradas()) {
                const tiempoAnterior = Math.floor(tiempoInactividad / 60);
                ultimaActividad = Date.now();
                tiempoInactividad = 0;
                umbralesNotificados = [];
                ultimoUmbralAlcanzado = 0; // Reiniciar el último umbral alcanzado
                
                if (tiempoAnterior > 0) {
                    // console.log(`🔄 Actividad detectada (escritura). Reiniciando contador de inactividad (anterior: ${tiempoAnterior} minutos)`);
                }
            }
        });

        txtMensaje.addEventListener('keydown', () => {
            if (vigilanciaActiva || verificarOpcionesServiciosMostradas()) {
                const tiempoAnterior = Math.floor(tiempoInactividad / 60);
                ultimaActividad = Date.now();
                tiempoInactividad = 0;
                umbralesNotificados = [];
                ultimoUmbralAlcanzado = 0; // Reiniciar el último umbral alcanzado
                
                if (tiempoAnterior > 0) {
                    // console.log(`🔄 Actividad detectada (teclado). Reiniciando contador de inactividad (anterior: ${tiempoAnterior} minutos)`);
                }
            }
        });
    }
});

// ! VALIDACION CAMPOS Y CONTROL VISUAL FORMULARIO
// * VALIDACION CAMPOS
// todo: validacion campo tipo grupo
async function valida_txt_tipoGrupo() {
    const txt_tipoGrupo = document.getElementById('txt_tipoGrupo');
    const txt_tipoGrupo_value = txt_tipoGrupo.value.trim();

    if (!txt_tipoGrupo_value) {
        campoInvalido(txt_tipoGrupo, 'Por favor complete este campo...', true);
    } else if (txt_tipoGrupo_value.length < 1 || txt_tipoGrupo_value.length > 44) {
        campoInvalido(txt_tipoGrupo, 'Este valor no es valido...', true);
    } else {
        campoValido(txt_tipoGrupo);
    }
}

// todo: validacion campo Nombres
async function valida_txt_nombres() {
    const txt_nombres = document.getElementById('txt_nombres');
    let txt_nombres_value = txt_nombres.value;

    // * Letra capital intercalada (solo letras y caracteres especiales del español)
    const regex = /^[A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]+$/;
    if (regex.test(txt_nombres_value)) {
        txt_nombres_value = txt_nombres_value.toLowerCase().replace(/^(.)|\s(.)/g, function ($1) {
            return $1.toUpperCase();
        });
        txt_nombres.value = txt_nombres_value;
    } else {
        txt_nombres.value = txt_nombres_value.replace(/[^A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]+/g, "")
    }

    // * Validación si está vacío
    if (!txt_nombres_value) {
        campoInvalido(txt_nombres, 'Por favor complete este campo...', true);
        return false;
    } else if (txt_nombres_value.length < 3 || txt_nombres_value.length > 44) {
        campoInvalido(txt_nombres, 'Este valor no es valido...', true);
        return false;
    } else {
        campoValido(txt_nombres);
        return true;
    }
}

// todo: validacion campo Apellidos
async function valida_txt_apellidos() {
    const txt_apellidos = document.getElementById('txt_apellidos');
    let txt_apellidos_value = txt_apellidos.value;

    // * Letra capital intercalada (solo letras y caracteres especiales del español)
    const regex = /^[A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]+$/;
    if (regex.test(txt_apellidos_value)) {
        txt_apellidos_value = txt_apellidos_value.toLowerCase().replace(/^(.)|\s(.)/g, function ($1) {
            return $1.toUpperCase();
        });
        txt_apellidos.value = txt_apellidos_value;
    } else {
        txt_apellidos.value = txt_apellidos_value.replace(/[^A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]+/g, "")
    }

    // * Validación si está vacío
    if (!txt_apellidos_value) {
        campoInvalido(txt_apellidos, 'Por favor complete este campo...', true);
        return false;
    } else if (txt_apellidos_value.length < 3 || txt_apellidos_value.length > 44) {
        campoInvalido(txt_apellidos, 'Este valor no es valido...', true);
        return false;
    } else {
        campoValido(txt_apellidos);
        return true;
    }
}

// todo: validacion campo Número de cédula
async function valida_txt_numeroCedula() {
    const txt_numeroCedula = document.getElementById('txt_numeroCedula');
    let txt_numeroCedula_value = txt_numeroCedula.value;

    // Solo acepta números y elimina cualquier otro carácter
    txt_numeroCedula_value = txt_numeroCedula_value.replace(/[^0-9]/g, '');
    txt_numeroCedula.value = txt_numeroCedula_value;

    // Validación si está vacío
    if (!txt_numeroCedula_value) {
        campoInvalido(txt_numeroCedula, 'Por favor complete este campo...', true);
        return false;
    } else if (/(\d)\1{10,}/.test(txt_numeroCedula_value)) {
        campoInvalido(txt_numeroCedula, 'Este valor no es valido...', true);
        return false;
    } else if (txt_numeroCedula_value.length < 5) {
        campoInvalido(txt_numeroCedula, 'El número de cédula debe tener al menos 5 dígitos...', true);
        return false;
    } else if (txt_numeroCedula_value.length > 12) {
        campoInvalido(txt_numeroCedula, 'El número de cédula no puede tener más de 12 dígitos...', true);
        return false;
    } else {
        campoValido(txt_numeroCedula);
        return true;
    }
}

// todo: validacion campo País Residencia
async function valida_txt_paisResidencia() {
    const txt_paisResidencia = document.getElementById('txt_paisResidencia');
    const txt_paisResidencia_value = txt_paisResidencia.value.trim();

    if (!txt_paisResidencia_value) {
        campoInvalido(txt_paisResidencia, 'Por favor complete este campo...', true);
        return false;
    } else if (txt_paisResidencia_value.length < 1 || txt_paisResidencia_value.length > 44) {
        campoInvalido(txt_paisResidencia, 'Este valor no es valido...', true);
        return false;
    } else {
        campoValido(txt_paisResidencia);
        return true;
    }
}

// todo: validacion campo Ciudad Residencia
async function valida_txt_ciudadResidencia() {
    const txt_ciudadResidencia = document.getElementById('txt_ciudadResidencia');
    let txt_ciudadResidencia_value = txt_ciudadResidencia.value;

    // * Letra capital intercalada (solo letras y caracteres especiales del español)
    const regex = /^[A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]+$/;
    if (regex.test(txt_ciudadResidencia_value)) {
        txt_ciudadResidencia_value = txt_ciudadResidencia_value.toLowerCase().replace(/^(.)|\s(.)/g, function ($1) {
            return $1.toUpperCase();
        });
        txt_ciudadResidencia.value = txt_ciudadResidencia_value;
    } else {
        txt_ciudadResidencia.value = txt_ciudadResidencia_value.replace(/[^A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]+/g, "")
    }

    // * Validación si está vacío
    if (!txt_ciudadResidencia_value) {
        campoInvalido(txt_ciudadResidencia, 'Por favor complete este campo...', true);
        return false;
    } else if (txt_ciudadResidencia_value.length < 3 || txt_ciudadResidencia_value.length > 44) {
        campoInvalido(txt_ciudadResidencia, 'Este valor no es valido...', true);
        return false;
    } else {
        campoValido(txt_ciudadResidencia);
        return true;
    }
}

// todo: validacion campo Indicativo país
async function valida_txt_indicativoPais() {
    const txt_indicativoPais = document.getElementById('txt_indicativoPais');
    let txt_indicativoPais_value = txt_indicativoPais.value;

    // * Solo acepta números y el símbolo +
    txt_indicativoPais_value = txt_indicativoPais_value.replace(/[^0-9+]/g, '');

    // * Asegurar que comience con +
    if (!txt_indicativoPais_value.startsWith('+')) {
        txt_indicativoPais_value = '+' + txt_indicativoPais_value.replace(/\+/g, '');
    }

    // * Actualizar el valor en el campo
    txt_indicativoPais.value = txt_indicativoPais_value;

    // * Validación si está vacío o solo tiene el +
    if (!txt_indicativoPais_value || txt_indicativoPais_value === '+') {
        campoInvalido(txt_indicativoPais, 'Por favor complete este campo...', true);
        return false;
    } else if (txt_indicativoPais_value.length < 2 || txt_indicativoPais_value.length > 10) {
        campoInvalido(txt_indicativoPais, 'El indicativo debe tener entre 2 y 10 dígitos después del +...', true);
        return false;
    } else {
        campoValido(txt_indicativoPais);
        return true;
    }
}

// todo: validacion campo Número de celular
async function valida_txt_numeroCelular() {
    const txt_numeroCelular = document.getElementById('txt_numeroCelular');
    let txt_numeroCelular_value = txt_numeroCelular.value;

    // * Solo acepta números
    txt_numeroCelular_value = txt_numeroCelular_value.replace(/[^0-9]/g, '');
    txt_numeroCelular.value = txt_numeroCelular_value;

    // * Validación si está vacío
    if (!txt_numeroCelular_value) {
        campoInvalido(txt_numeroCelular, 'Por favor complete este campo...', true);
        return false;
    } else if (txt_numeroCelular_value.length < 10 || txt_numeroCelular_value.length > 15) {
        campoInvalido(txt_numeroCelular, 'El número de celular debe tener entre 10 y 15 dígitos...', true);
        return false;
    } else {
        campoValido(txt_numeroCelular);
        return true;
    }
}

// todo: validacion campo Correo electrónico
async function valida_txt_correoElectronico() {
    const txt_correoElectronico = document.getElementById('txt_correoElectronico');
    let txt_correoElectronico_value = txt_correoElectronico.value;

    // * Validación si está vacío
    if (!txt_correoElectronico_value) {
        campoInvalido(txt_correoElectronico, 'Por favor complete este campo...', true);
        return false;
    } else {
        // Validar formato de correo y evitar dos puntos seguidos
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        const hasConsecutiveDots = /\.{2,}/.test(txt_correoElectronico_value);

        if (hasConsecutiveDots) {
            campoInvalido(txt_correoElectronico, 'El correo electrónico no puede contener dos puntos seguidos...', true);
            return false;
        } else if (!emailRegex.test(txt_correoElectronico_value)) {
            campoInvalido(txt_correoElectronico, 'El correo electrónico no es válido...', true);
            return false;
        } else {
            campoValido(txt_correoElectronico);
            return true;
        }
    }
}

// Agregar función de validación para el checkbox
async function valida_txt_autorizacionDatosPersonales() {
    const checkbox = document.getElementById('autorizacionDatosPersonales');
    if (!checkbox.checked) {
        checkboxInvalido(checkbox, 'Debe aceptar los términos y condiciones...');
        return false;
    } else {
        checkboxValido(checkbox);
        return true;
    }
}

async function listarConversacionCompleta() {
    try {
        // 1. Mostrar toda la conversación
        const response = await fetch('/widget/mensaje/listarConversacion?idChatWeb=' + idChatWeb, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'origin': window.location.origin
            },
        });
        const result = await response.json();

        const conversacionDiv = document.getElementById('conversacion');
        conversacionDiv.innerHTML = '';
        // Reiniciar registro local al reconstruir
        renderedMessageIds.clear();

        const mensajes = result.data;
        mensajes.forEach((mensaje) => {
            const mensajeDiv = document.createElement('div');
            mensajeDiv.className = (mensaje.ESTADO === 'Enviado' ? 'mensaje-enviado' : 'mensaje-recibido') + ' mensaje-mostrado';
            if (mensaje.ID_MENSAJE) {
                mensajeDiv.setAttribute('data-id-mensaje', mensaje.ID_MENSAJE);
                renderedMessageIds.add(mensaje.ID_MENSAJE);
            }
            // Agregar atributo para identificar el tipo de mensaje
            if (mensaje.TIPO) {
                mensajeDiv.setAttribute('data-tipo-mensaje', mensaje.TIPO);
            }
            mensajeDiv.innerHTML = `<div class="texto">${mensaje.CONTENIDO}</div>`;
            conversacionDiv.appendChild(mensajeDiv);
        });

        // NOTA: No marcamos mensajes como leídos desde el frontend.
    } catch (error) {
        console.log('❌ Error en listarConversacionCompleta', error);
    }
}

// marcarMensajesNoLeidosComoLeidos(): deshabilitado por diseño (mensajes quedan "Leido" en backend)

function ajustarAltoChat() {
    var main = document.getElementById('main');
    if (main) {
        main.style.height = window.innerHeight + 'px';
    }
}
window.addEventListener('resize', ajustarAltoChat);
window.addEventListener('orientationchange', ajustarAltoChat);
document.addEventListener('DOMContentLoaded', ajustarAltoChat);

// Al final de la sección de eventos de actividad globales, agregar:
document.addEventListener('DOMContentLoaded', () => {
    // Agregar evento de scroll al contenedor de la conversación (para móviles y contenedores con overflow)
    const conversacionDiv = document.getElementById('conversacion');
    if (conversacionDiv) {
        conversacionDiv.addEventListener('scroll', () => {
            // No considerar scroll como actividad real del usuario para no resetear inactividad
        });
    }

    // Agregar observador para mensajes nuevos (no cuenta como actividad del usuario)
    const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                const nuevoMensaje = mutation.addedNodes[0];
                if (nuevoMensaje.nodeType === Node.ELEMENT_NODE &&
                    (nuevoMensaje.classList.contains('mensaje-recibido') ||
                        nuevoMensaje.classList.contains('mensaje-enviado'))) {
                    // Si es un mensaje recibido, no modificar ultimaActividad
                }
            }
        });
    });

    if (conversacionDiv) {
        observer.observe(conversacionDiv, { childList: true, subtree: true });
    }
});

// ! INICIALIZAR SOCKET.IO CON TODOS LOS LISTENERS
document.addEventListener('DOMContentLoaded', function() {
    // Verificar que io esté disponible
    if (typeof io === 'undefined') {
        console.error('❌ Socket.IO no está cargado. Verifica que el script se incluya correctamente.');
        return;
    }

    // Configurar Socket.IO con opciones de reconexión
    socket = io({
        reconnection: true,
        reconnectionDelay: 1000, // 1 segundo de delay entre intentos de reconexión
        reconnectionDelayMax: 5000, // 5 segundos de delay máximo entre intentos de reconexión
        reconnectionAttempts: 15, // 15 intentos de reconexión
        timeout: 20000 // 20 segundos de timeout de conexión
    });

    // console.log('🔌 Socket.IO inicializado');

    // ========================================================================
    // LISTENER: connect - Conexión exitosa
    // ========================================================================
    socket.on('connect', function() {
        console.log('✅ Conectado a Socket.IO');
        socketReconectando = false;
        
        // Si ya tenemos un chat, unirnos y sincronizar
        if (idChatWeb) {
            socket.emit('joinChat', { chatId: idChatWeb });
            // Sincronizar después de un breve delay para asegurar que el join se procesó
            setTimeout(() => {
                sincronizarChatInicial();
            }, 500);
        }
    });

    // ========================================================================
    // LISTENER: disconnect - Desconexión
    // ========================================================================
    socket.on('disconnect', function(reason) {
        console.log('❌ Desconectado de Socket.IO:', reason);
        socketReconectando = true;
        
        // Mostrar indicador de desconexión si no es un cierre intencional
        if (reason !== 'io client disconnect') {
            mostrarIndicadorConexion('Desconectado. Reconectando...', 'warning');
        }
    });

    // ========================================================================
    // LISTENER: reconnect - Reconexión exitosa
    // ========================================================================
    socket.on('reconnect', function(attemptNumber) {
        console.log('🔄 Reconectado a Socket.IO después de', attemptNumber, 'intentos');
        socketReconectando = false;
        ocultarIndicadorConexion();
        
        // Re-sincronizar después de reconectar
        if (idChatWeb) {
            socket.emit('joinChat', { chatId: idChatWeb });
            setTimeout(() => {
                sincronizarChatInicial();
            }, 500);
        }
    });

    // ========================================================================
    // LISTENER: reconnect_attempt - Intento de reconexión
    // ========================================================================
    socket.on('reconnect_attempt', function(attemptNumber) {
        // console.log('🔄 Intento de reconexión', attemptNumber);
        mostrarIndicadorConexion(`Reconectando... (intento ${attemptNumber})`, 'info');
    });

    // ========================================================================
    // LISTENER: newMessage - Nuevo mensaje recibido
    // ========================================================================
    socket.on('newMessage', function(mensaje) {
        // console.log('📨 Mensaje recibido via Socket.IO:', mensaje);
        agregarMensajeAConversacion(mensaje);

        // Si llega un mensaje del bot, dejamos de “esperar” y limpiamos avisos.
        try {
            const estado = mensaje.ESTADO || mensaje.msg_estado || mensaje.estado || '';
            if (typeof estado === 'string' && estado.toLowerCase() === 'enviado') {
                const tipo = (mensaje.TIPO || mensaje.msg_tipo || mensaje.tipo || '').toString().toLowerCase();
                const desc = (mensaje.DESCRIPCION || mensaje.msg_descripcion || mensaje.descripcion || '').toString().toLowerCase();
                const esAvisoEspera = tipo === 'error api' && desc.startsWith('esperando respuesta de soulchat');
                if (!esAvisoEspera) {
                    finalizarEsperaRespuestaExterna();
                }
            }
        } catch (e) { }
        
        // Marcar automáticamente como leído si el mensaje está "No Leído"
        // Marcar TODOS los mensajes mostrados (tanto del bot "Enviado" como del usuario "Recibido")
        const lectura = mensaje.LECTURA || mensaje.msg_lectura || 'No Leído';
        const estado = mensaje.ESTADO || mensaje.msg_estado || 'Recibido';
        const idMensaje = mensaje.ID_MENSAJE || mensaje.msg_id;
        
                // NOTA: No marcamos mensajes como leídos desde el frontend.
                // Regla de negocio: los mensajes se persisten como "Leido" en el backend.
        
        // NO reiniciar contador de inactividad cuando llega un mensaje del bot
        // Solo se reinicia con actividad del usuario (clicks, escritura, envío de mensajes)
    });

    // ========================================================================
    // LISTENER: soulChatMessage - Mensaje desde SoulChat
    // ========================================================================
    socket.on('soulChatMessage', function(data) {
        // console.log('🤖 Mensaje SoulChat recibido:', data);
        if (data.message) {
            agregarMensajeAConversacion(data.message);
            finalizarEsperaRespuestaExterna();
            
            // Marcar automáticamente como leído si el mensaje está "No Leído"
            // Marcar TODOS los mensajes mostrados (tanto del bot "Enviado" como del usuario "Recibido")
            const mensaje = data.message;
            const lectura = mensaje.LECTURA || mensaje.msg_lectura || 'No Leído';
            const estado = mensaje.ESTADO || mensaje.msg_estado || 'Enviado';
            const idMensaje = mensaje.ID_MENSAJE || mensaje.msg_id;
            
            // NOTA: No marcamos mensajes como leídos desde el frontend.
            // Regla de negocio: los mensajes se persisten como "Leido" en el backend.
        }
    });

    // ========================================================================
    // LISTENER: chatCreated - Chat creado
    // ========================================================================
    socket.on('chatCreated', function(data) {
        // console.log('💬 Chat creado:', data);
        if (data.chatId === idChatWeb) {
            // Sincronizar el chat recién creado
            sincronizarChatInicial();
        }
    });

    // ========================================================================
    // LISTENER: chatClosed - Chat cerrado
    // ========================================================================
    socket.on('chatClosed', function(data) {
        // console.log('🔒 Chat cerrado:', data);
        if (data.chatId === idChatWeb) {
            chatFinalizado = true;
            deshabilitarFormularioMensaje();
            detenerVigilanciaInactividad();
            
            // OCULTAR PERMANENTEMENTE FORMULARIO Y ADJUNTOS cuando el chat se cierra
            const contentFormTexto = document.getElementById('contentFormTexto');
            const contentAdjuntos = document.getElementById('contentAdjuntos');
            
            if (contentFormTexto) {
                contentFormTexto.classList.add('hide');
                contentFormTexto.style.display = 'none';
            }
            
            if (contentAdjuntos) {
                contentAdjuntos.classList.add('hide');
                contentAdjuntos.style.display = 'none';
            }
            
            // Mostrar mensaje de cierre si existe
            if (data.message) {
                Swal.fire({
                    icon: 'info',
                    title: 'Chat cerrado',
                    text: data.message,
                    timer: 5000
                });
            }
        }
    });

    // ========================================================================
    // LISTENER: chatStatusChanged - Estado del chat cambió
    // ========================================================================
    socket.on('chatStatusChanged', function(data) {
        // console.log('📊 Estado del chat cambió:', data);
        if (data.chatId === idChatWeb) {
            // Actualizar UI según el nuevo estado si es necesario
            if (data.status === 'Cerrado') {
                chatFinalizado = true;
                deshabilitarFormularioMensaje();
                
                // OCULTAR PERMANENTEMENTE FORMULARIO Y ADJUNTOS cuando el estado cambia a "Cerrado"
                const contentFormTexto = document.getElementById('contentFormTexto');
                const contentAdjuntos = document.getElementById('contentAdjuntos');
                
                if (contentFormTexto) {
                    contentFormTexto.classList.add('hide');
                    contentFormTexto.style.display = 'none';
                }
                
                if (contentAdjuntos) {
                    contentAdjuntos.classList.add('hide');
                    contentAdjuntos.style.display = 'none';
                }
            }
        }
    });

    // ========================================================================
    // LISTENER: fileUploaded - Archivo subido
    // ========================================================================
    socket.on('fileUploaded', function(data) {
        // console.log('📎 Archivo subido:', data);
        if (data.chatId === idChatWeb) {
            // Mostrar confirmación de archivo subido
            // console.log('✅ Archivo subido exitosamente:', data.fileData);
            // El mensaje con el archivo ya fue agregado por newMessage
        }
    });

    // ========================================================================
    // LISTENER: inactivityAlert - Alerta de inactividad
    // ========================================================================
    socket.on('inactivityAlert', function(data) {
        // console.log('⏰ Alerta de inactividad recibida:', data);
        if (data.chatId === idChatWeb) {
            if (data.tipo === 'cierre') {
                // El chat será cerrado por inactividad (5 minutos)
                // console.log('🚨 Chat cerrado por inactividad (5 minutos)');
                chatFinalizado = true;
                deshabilitarFormularioMensaje();
                detenerVigilanciaInactividad();
            } else if (data.tipo === 'alerta') {
                // Las alertas de 2, 3, 4 minutos ya se manejan en el backend
                // Los mensajes de alerta se crean en el backend y se muestran automáticamente
                // console.log(`⏰ Alerta de inactividad: ${data.tiempoInactividad} minutos`);
            }
        }
    });

    // ========================================================================
    // LISTENER: messageRead - Mensaje marcado como leído
    // ========================================================================
    socket.on('messageRead', function(data) {
        // console.log('👁️ Mensaje leído:', data);
        // Actualizar UI si es necesario (ej: cambiar icono de no leído)
    });

    // ========================================================================
    // LISTENER: chatHistory - Historial del chat recibido
    // ========================================================================
    socket.on('chatHistory', function(data) {
        // console.log('📜 Historial del chat recibido:', data.total, 'mensajes');
        if (data.chatId === idChatWeb && data.messages && data.messages.length > 0) {
            // Procesar mensajes del historial (solo los que no estén ya renderizados)
            data.messages.forEach(mensaje => {
                const idMensaje = mensaje.ID_MENSAJE || mensaje.msg_id;
                if (!renderedMessageIds.has(idMensaje)) {
                    agregarMensajeAConversacion(mensaje);
                }
            });
            
            // Ordenar mensajes por fecha (los más antiguos primero)
            ordenarMensajesPorFecha();
            
            // Scroll al final
            setTimeout(() => {
                desplazarScrollConversacion();
                desplazarScrollVentana();
            }, 100);

            // Si el último mensaje es del usuario y no hay respuesta del bot, mostrar typing + aviso “en cola”.
            try {
                const ultimo = data.messages[data.messages.length - 1];
                const estadoUltimo = (ultimo?.ESTADO || ultimo?.msg_estado || '').toString().toLowerCase();
                const tipoUltimo = (ultimo?.TIPO || ultimo?.msg_tipo || '').toString().toLowerCase();
                const esUsuario = estadoUltimo === 'recibido';
                const esTipoExcluido = ['formulario', 'error api', 'fin chat'].includes(tipoUltimo);
                if (esUsuario && !esTipoExcluido) {
                    iniciarEsperaRespuestaExterna();
                } else {
                    finalizarEsperaRespuestaExterna();
                }
            } catch (e) { }
        }
    });

    // ========================================================================
    // LISTENER: chatStatus - Estado del chat recibido
    // ========================================================================
    socket.on('chatStatus', function(data) {
        // console.log('📊 Estado del chat recibido:', data);
        if (data.chatId === idChatWeb) {
            // Actualizar estado local si es necesario
            if (data.gestion === 'Cerrado') {
                chatFinalizado = true;
                deshabilitarFormularioMensaje();
                
                // OCULTAR PERMANENTEMENTE FORMULARIO Y ADJUNTOS cuando el estado es "Cerrado"
                const contentFormTexto = document.getElementById('contentFormTexto');
                const contentAdjuntos = document.getElementById('contentAdjuntos');
                
                if (contentFormTexto) {
                    contentFormTexto.classList.add('hide');
                    contentFormTexto.style.display = 'none';
                }
                
                if (contentAdjuntos) {
                    contentAdjuntos.classList.add('hide');
                    contentAdjuntos.style.display = 'none';
                }
            }
        }
    });

    // ========================================================================
    // LISTENER: joinedChat - Confirmación de unión al chat
    // ========================================================================
    socket.on('joinedChat', function(data) {
        // console.log('🔗 Unido al chat:', data.chatId);
        if (data.chatId === idChatWeb) {
            // Sincronizar después de unirse
            sincronizarChatInicial();
        }
    });

    // ========================================================================
    // LISTENER: messageSent - Confirmación de mensaje enviado
    // ========================================================================
    socket.on('messageSent', function(data) {
        // console.log('✅ Mensaje enviado confirmado:', data);
        // Limpiar campo de mensaje si es necesario
        const txtMensaje = document.getElementById('txt_mensaje');
        if (txtMensaje && data.status === 'success') {
            txtMensaje.value = '';
        }
    });

    // ========================================================================
    // LISTENER: error - Error del servidor
    // ========================================================================
    socket.on('error', function(data) {
        console.error('❌ Error de socket:', data);
        
        // Manejar diferentes tipos de errores
        if (data.code === 'CHAT_NOT_FOUND') {
            Swal.fire({
                icon: 'error',
                title: 'Chat no encontrado',
                text: 'El chat al que intentas acceder no existe.'
            });
        } else if (data.code === 'MESSAGE_ERROR') {
            Swal.fire({
                icon: 'error',
                title: 'Error al enviar mensaje',
                text: data.message || 'No se pudo enviar el mensaje. Por favor intenta de nuevo.'
            });
        } else {
            // Error genérico
            Swal.fire({
                icon: 'error',
                title: 'Error',
                text: data.message || 'Ha ocurrido un error. Por favor intenta de nuevo.'
            });
        }
    });

    // ========================================================================
    // LISTENER: pong - Respuesta de heartbeat
    // ========================================================================
    socket.on('pong', function(data) {
        // Heartbeat funcionando correctamente
        // console.log('💓 Heartbeat recibido');
    });

    // ========================================================================
    // FUNCIÓN GLOBAL: Unirse a un chat
    // ========================================================================
    window.joinChatSocket = function(chatId) {
        if (socket && socket.connected) {
            socket.emit('joinChat', { chatId: chatId });
            // console.log('🔗 Uniéndose al chat via Socket.IO:', chatId);
        } else {
            console.error('❌ Socket no conectado, no se puede unir al chat');
            // Intentar reconectar
            if (socket) {
                socket.connect();
            }
        }
    };

    // ========================================================================
    // FUNCIONES AUXILIARES PARA INDICADORES DE CONEXIÓN
    // ========================================================================
    function mostrarIndicadorConexion(mensaje, tipo = 'info') {
        // Crear o actualizar indicador de conexión
        let indicador = document.getElementById('socket-connection-indicator');
        if (!indicador) {
            indicador = document.createElement('div');
            indicador.id = 'socket-connection-indicator';
            indicador.style.cssText = 'position: fixed; top: 10px; right: 10px; padding: 10px; background: #ff9800; color: white; border-radius: 5px; z-index: 10000; font-size: 12px;';
            document.body.appendChild(indicador);
        }
        indicador.textContent = mensaje;
        indicador.style.background = tipo === 'warning' ? '#ff9800' : '#2196F3';
    }

    function ocultarIndicadorConexion() {
        const indicador = document.getElementById('socket-connection-indicator');
        if (indicador) {
            indicador.remove();
        }
    }

    // ========================================================================
    // FUNCIÓN: Ordenar mensajes por fecha
    // ========================================================================
    function ordenarMensajesPorFecha() {
        const conversacionDiv = document.getElementById('conversacion');
        if (!conversacionDiv) return;

        // IMPORTANTE: No incluir el typing indicator en el ordenamiento.
        // Si se ordena, como no tiene data-fecha/data-id-mensaje queda con 0 y sube al inicio.
        const typingIndicator = document.getElementById('typing-indicator');

        const mensajes = Array.from(conversacionDiv.children).filter((el) => el.id !== 'typing-indicator');
        mensajes.sort((a, b) => {
            const fechaA = a.getAttribute('data-fecha') || a.getAttribute('data-id-mensaje') || 0;
            const fechaB = b.getAttribute('data-fecha') || b.getAttribute('data-id-mensaje') || 0;
            return parseInt(fechaA) - parseInt(fechaB);
        });

        mensajes.forEach(mensaje => conversacionDiv.appendChild(mensaje));

        // Re-anclar typing al final si está visible
        if (typingIndicator) {
            conversacionDiv.appendChild(typingIndicator);
        }
    }
});

// * AGREGAR MENSAJE A LA CONVERSACIÓN (Mejorado para Socket.IO)
function agregarMensajeAConversacion(mensaje) {
    const conversacionDiv = document.getElementById('conversacion');
    if (!conversacionDiv) {
        // console.warn('⚠️ Contenedor de conversación no encontrado');
        return;
    }

    // Normalizar datos del mensaje (puede venir en diferentes formatos)
    const idMensajeActual = mensaje.ID_MENSAJE || mensaje.msg_id || mensaje.id || Date.now().toString();
    const estado = mensaje.ESTADO || mensaje.msg_estado || mensaje.estado || 'Recibido';
    const tipo = mensaje.TIPO || mensaje.msg_tipo || mensaje.tipo || 'texto';
    const contenido = mensaje.CONTENIDO || mensaje.msg_contenido || mensaje.contenido || '';
    const fecha = mensaje.FECHA || mensaje.msg_fecha || mensaje.fecha || new Date().toISOString();
    const descripcion = mensaje.DESCRIPCION || mensaje.msg_descripcion || mensaje.descripcion || '';

    // FILTRAR MENSAJES DE PRUEBA - No mostrar mensajes que contengan texto de prueba
    const contenidoNormalizado = contenido.toLowerCase().trim();
    const mensajesPruebaFiltrados = [
        'mensaje de prueba simulando',
        'mensaje de prueba',
        'prueba simulando soul',
        'simulando soul chat'
    ];
    
    const esMensajePrueba = mensajesPruebaFiltrados.some(texto => 
        contenidoNormalizado.includes(texto.toLowerCase())
    );
    
    if (esMensajePrueba) {
        // console.log('🚫 Mensaje de prueba filtrado y no mostrado:', contenido.substring(0, 50));
        return; // No mostrar mensajes de prueba
    }

    // Evitar duplicados
    if (renderedMessageIds.has(idMensajeActual)) {
        // console.log('⚠️ Mensaje duplicado ignorado:', idMensajeActual);
        return;
    }

    // Crear elemento del mensaje
    const mensajeDiv = document.createElement('div');
    mensajeDiv.className = (estado === 'Enviado' ? 'mensaje-enviado' : 'mensaje-recibido') + ' mensaje-mostrado';
    mensajeDiv.setAttribute('data-id-mensaje', idMensajeActual);
    mensajeDiv.setAttribute('data-tipo-mensaje', tipo);
    if (descripcion) {
        mensajeDiv.setAttribute('data-descripcion', descripcion);
    }
    mensajeDiv.setAttribute('data-fecha', new Date(fecha).getTime());

    const textoDiv = document.createElement('div');
    textoDiv.className = 'texto';

    const remitenteDiv = document.createElement('div');
    remitenteDiv.className = 'remitente';
    remitenteDiv.textContent = estado === 'Enviado' ? 'ChatBot' : 'Usuario';

    textoDiv.appendChild(remitenteDiv);
    textoDiv.innerHTML += contenido;

    mensajeDiv.appendChild(textoDiv);
    
    // CRÍTICO: Insertar mensaje en la posición correcta según su ID para garantizar orden
    // Esto asegura que aunque los mensajes lleguen desordenados por Socket.IO, se muestren en orden correcto
    const todosLosMensajes = conversacionDiv.querySelectorAll('[data-id-mensaje]');
    let insertado = false;
    const idMensajeNum = parseInt(idMensajeActual) || 0;
    
    // Buscar la posición correcta insertando antes del primer mensaje con ID mayor
    for (let i = 0; i < todosLosMensajes.length; i++) {
        const idMensajeExistente = parseInt(todosLosMensajes[i].getAttribute('data-id-mensaje')) || 0;
        if (idMensajeNum < idMensajeExistente) {
            conversacionDiv.insertBefore(mensajeDiv, todosLosMensajes[i]);
            insertado = true;
            break;
        }
    }
    
    // Si no se insertó antes de ningún mensaje, agregar al final
    if (!insertado) {
        conversacionDiv.appendChild(mensajeDiv);
    }

    // Registrar mensaje como renderizado
    renderedMessageIds.add(idMensajeActual);

    // Scroll suave al final
    setTimeout(() => {
        desplazarScrollConversacion();
        desplazarScrollVentana();
    }, 50);

    // ========================================================================
    // REGLA UX: Si se renderiza un mensaje del USUARIO (Recibido),
    // debemos mostrar typing inmediatamente (esperando respuesta externa).
    // Esto NO depende del ACK para evitar carreras (ACK vs render).
    // ========================================================================
    try {
        const estadoLower = (estado || '').toString().toLowerCase();
        const tipoLower = (tipo || '').toString().toLowerCase();
        const hayError429Activo = document.querySelector('.mensaje-error-429');

        // Solo aplicar después del formulario inicial (cuando el chat está realmente “en conversación”)
        const datosDiligenciadosPresente = verificarOpcionesServiciosMostradas();

        if (!chatFinalizado && !hayError429Activo && datosDiligenciadosPresente && estadoLower === 'recibido') {
            // Excluir casos especiales donde no queremos poner typing (si aplica)
            const tiposExcluidosUsuario = ['formulario'];
            if (!tiposExcluidosUsuario.includes(tipoLower)) {
                // Iniciar estado de espera (typing forzado)
                iniciarEsperaRespuestaExterna();
            }
        }
    } catch (e) { }

    // Lógica adicional según tipo de mensaje
    if (estado === 'Enviado') {
        // Si es mensaje de tipo "Fin Chat", ocultar permanentemente el formulario
        if (tipo === 'Fin Chat') {
            marcarChatComoFinalizado();
            const contentFormTextoFinChat = document.getElementById('contentFormTexto');
            const contentAdjuntosFinChat = document.getElementById('contentAdjuntos');
            
            if (contentFormTextoFinChat) {
                contentFormTextoFinChat.classList.add('hide');
                contentFormTextoFinChat.style.display = 'none';
            }
            
            if (contentAdjuntosFinChat) {
                contentAdjuntosFinChat.classList.add('hide');
                contentAdjuntosFinChat.style.display = 'none';
            }
        } else if (!chatFinalizado && tipo !== 'Formulario' && tipo !== 'Error API' && tipo !== 'Fin Chat') {
            setTimeout(() => {
                asegurarFormularioVisible();
            }, 100);
        }
    }

    // Eliminar typing indicator cuando llega un mensaje REAL del ChatBot (respuesta).
    // EXCEPCIÓN: el aviso “gestionando solicitud” (tipo Error API + descripción de espera)
    // NO debe quitar el typing.
    if (estado === 'Enviado') {
        const tipoLower = (tipo || '').toString().toLowerCase();
        const descLower = (descripcion || '').toString().toLowerCase();
        const esAvisoEspera = tipoLower === 'error api' && descLower.startsWith('esperando respuesta de soulchat');

        if (!esAvisoEspera) {
            finalizarEsperaRespuestaExterna();
            eliminarTypingIndicator();
        } else {
            // Mantener typing y mantener estado de espera
            iniciarEsperaRespuestaExterna();
        }
    }

    // IMPORTANTE: Manejar inactividad según el tipo de mensaje
    // Solo activar inactividad si el mensaje del bot NO es de tipo excluido
    if (vigilanciaActiva) {
        if (estado === 'Enviado') {
            // Verificar que el tipo de mensaje NO esté excluido
            // CRÍTICO: 'Inactividad' debe estar excluido para que las alertas de inactividad NO reseteen el contador
            // Si se resetea el contador cuando se muestra una alerta, nunca avanzará a las siguientes alertas
            const tiposExcluidos = ['Fin Chat', 'Error API', 'Formulario', 'Inactividad'];
            const tipoMensajeExcluido = tiposExcluidos.includes(tipo);
            
            if (!tipoMensajeExcluido) {
                // Cuando el BOT envía un mensaje válido: INICIAR/REINICIAR el contador de inactividad
                // Este es el momento desde el cual se cuenta la inactividad del usuario
                // El usuario tiene 2 minutos para responder después de que el bot envía un mensaje
                ultimaActividad = Date.now();
                tiempoInactividad = 0;
                umbralesNotificados = [];
                ultimoUmbralAlcanzado = 0;
                // console.log(`⏱️ Bot envió mensaje válido (tipo: ${tipo}). Iniciando contador de inactividad desde este momento.`);
            } else {
                // console.log(`⏸️ Bot envió mensaje de tipo excluido (${tipo}). NO se inicia contador de inactividad.`);
            }
        } else if (estado === 'Recibido') {
            // Cuando el USUARIO envía un mensaje: REINICIAR completamente el contador
            // El usuario está activo, no hay inactividad
            ultimaActividad = Date.now();
            tiempoInactividad = 0;
            umbralesNotificados = [];
            ultimoUmbralAlcanzado = 0;
            // console.log('🔄 Usuario envió mensaje. Reiniciando contador de inactividad.');
        }
    }
}