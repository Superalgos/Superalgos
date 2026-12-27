exports.newFoundationsTaskModulesEventServerClient = function (host, port) {

    const MODULE = "Task Server "

    const INFO_LOG = false

    let thisObject = {
        initialize: initialize,
        finalize: finalize,
        createEventHandler: createEventHandler,
        deleteEventHandler: deleteEventHandler,
        listenToEvent: listenToEvent,
        stopListening: stopListening,
        raiseEvent: raiseEvent
    }

    let eventListeners = new Map()
    let responseWaiters = new Map()

    let WEB_SOCKETS_CLIENT
    const WEB_SOCKET = SA.nodeModules.ws
    
    let isAlive = false
    let pingInterval

    if (host === undefined) {
        host = 'localhost'
    }
    if (port === undefined) {
        port = global.env.PLATFORM_WEB_SOCKETS_INTERFACE_PORT  
    }
     
    let messageCounter = 0
    let commandCounter = 0
    let connectionString = undefined

    return thisObject

    function initialize(callBackFunction) {

        setuptWebSockets(callBackFunction)

    }

    function setuptWebSockets(callBackFunction) {
        try {

            if (INFO_LOG === true) {
                SA.logger.info('setuptWebSockets at ' + host + ':' + port)
            }

            connectionString = 'ws://' + host + ':' + port
            SA.logger.debug(TS.id + ' creating WS connection to ' + connectionString)
            WEB_SOCKETS_CLIENT = new WEB_SOCKET(connectionString)

            WEB_SOCKETS_CLIENT.onerror = err => {
                SA.logger.error('Task Server -> Event Server Client -> setuptWebSockets -> On connection error -> error = ' + err.stack)
                SA.logger.error('This could mean that the port '+ port +' is taken by some other app running at your system. To resolve this issue, please pick another port number and change it at the .ENV file inside the Superalgos folder AND at the .Environment.js  file inside the TaskServer folder. After that run the app again. ')
                SA.logger.error('If you are debugging, it can also mean that the Superalgos Platform Client is not running. ')
            }
            WEB_SOCKETS_CLIENT.onopen = () => {
                try {
                    if (INFO_LOG === true) {
                        SA.logger.info('Websocket connection opened.')
                    }
                    
                    /* Send keepalive message every 10 seconds */
                    isAlive = true
                    clearInterval(pingInterval)
                    pingInterval = setInterval(ping, 10000)

                    if (callBackFunction !== undefined) {
                        callBackFunction()
                    }
                } catch(err) {
                    SA.logger.error('Task Server -> Event Server Client -> setuptWebSockets ->  onopen -> err = ' + err.stack) 
                }
            }
            WEB_SOCKETS_CLIENT.on('pong', heartbeat)
            WEB_SOCKETS_CLIENT.onmessage = e => {
                try {
                    /* If we receive a message, the connection is alive. */                    
                    heartbeat()
                    
                    if (INFO_LOG === true) {
                        SA.logger.info('Websocket Message Received: ' + e.data.substring(0, 1000))
                    }

                    let message = JSON.parse(e.data)

                    if (message.action === 'Event Raised') {
                        let key
                        if (message.callerId !== undefined) {
                            key = message.eventHandlerName + '-' + message.eventType + '-' + message.callerId
                        } else {
                            key = message.eventHandlerName + '-' + message.eventType
                        }
                        let handler = eventListeners.get(key)
                        if (handler) {
                            handler.callBack(message)
                        //} else {
                        //    SA.logger.error(`handler not found in eventListeners. key = ${key}`)
                        }
                        return
                    }

                    if (message.action === 'Event Server Response') {
                        let handler = responseWaiters.get(message.callerId)
                        if (handler) {
                            handler(message)
                        //} else {
                        //    SA.logger.error(`handler not found in responseWaiters. message.callerId = ${message.callerId}`)
                        }
                        return
                    }
                } catch (err) {
                     SA.logger.error('Task Server -> Event Server Client -> setuptWebSockets ->  onmessage -> err = ' + err.stack) 
                }
            }
        } catch (err) {
             SA.logger.error('Task Server -> Event Server Client -> setuptWebSockets ->  err = ' + err.stack) 
        }
    }

    function finalize() {
        /* Before disconnecting we will force all eventListeners to stop listening. */
        const eventListenersArray = [...eventListeners.values()]
        for (let i = 0; i < eventListenersArray.length; i++) {
            let handler = eventListenersArray[i]
            let eventCommand = {
                action: 'stopListening',
                eventHandlerName: handler.eventHandlerName,
                eventType: handler.eventType,
                callerId: handler.callerId
            }
            sendCommand(eventCommand)
        }
        clearInterval(pingInterval)
        WEB_SOCKETS_CLIENT.close();
    }

    function sendCommand(command, responseCallBack, eventsCallBack) {
        try {
            if (command.action === 'listenToEvent') {
                let key
                if (command.callerId) {
                    key = command.eventHandlerName + '-' + command.eventType + '-' + command.callerId
                } else {
                    key = command.eventHandlerName + '-' + command.eventType
                }
                let handler = {
                    eventHandlerName: command.eventHandlerName,
                    eventType: command.eventType,
                    callerId: command.callerId,
                    callBack: eventsCallBack
                }
                eventListeners.set(key, handler)
            }
            if (command.callerId && responseCallBack) {
                responseWaiters.set(command.callerId, responseCallBack)
            }
    
            if (WEB_SOCKETS_CLIENT.readyState === 1) { // 1 means connected and ready.
    
                WEB_SOCKETS_CLIENT.send("Task Server" + "|*|" + "|*|"  + JSON.stringify(command))
    
            } else {
                SA.logger.error('Task Server -> Event Server Client -> setuptWebSockets -> sendCommand -> WebSocket message could not be sent because the connection was not ready. Message = ' + JSON.stringify(command))
            }
        } catch(err) {
             SA.logger.error('Task Server -> Event Server Client -> sendCommand ->  err = ' + err.stack) 
        }
    }

    function ping() {
        if (isAlive === false) {
            clearInterval(pingInterval)
            WEB_SOCKETS_CLIENT.terminate()
            SA.logger.error('Task Server -> Event Server Client -> No connection keep-alive signal received. Terminating and trying to re-initialize.')
            setuptWebSockets()
            return
        }
        SA.logger.debug('event server websocket ready state ' + WEB_SOCKETS_CLIENT.readyState + ' === ' + WEB_SOCKET.OPEN)
        if(WEB_SOCKETS_CLIENT.readyState === WEB_SOCKET.OPEN) {
            isAlive = false
            WEB_SOCKETS_CLIENT.ping()
        }
    }

    function heartbeat() {
        isAlive = true
        SA.logger.debug(TS.id + ' received pong heart beat from ' + connectionString)
    }
    
    function createEventHandler(eventHandlerName, callerId, responseCallBack) {
        let eventCommand = {
            action: 'createEventHandler',
            eventHandlerName: eventHandlerName,
            callerId: callerId
        }
        sendCommand(eventCommand, responseCallBack)
    }

    function deleteEventHandler(eventHandlerName, callerId, responseCallBack) {
        let eventCommand = {
            action: 'deleteEventHandler',
            eventHandlerName: eventHandlerName,
            callerId: callerId
        }
        sendCommand(eventCommand, responseCallBack)
    }

    function listenToEvent(eventHandlerName, eventType, extraData, callerId, responseCallBack, eventsCallBack) {
        let eventCommand = {
            action: 'listenToEvent',
            eventHandlerName: eventHandlerName,
            eventType: eventType,
            extraData: extraData,
            callerId: callerId
        }
        sendCommand(eventCommand, responseCallBack, eventsCallBack)
    }

    function stopListening(eventHandlerName, eventType, eventSubscriptionId, callerId, responseCallBack) {
        /* User either needs to specify a valid eventSubscriptionId OR the 3 params: eventHandlerName, eventType, callerId which were used when start listening to events. */
        let eventCommand = {
            action: 'stopListening',
            eventHandlerName: eventHandlerName,
            eventType: eventType,
            eventSubscriptionId: eventSubscriptionId,
            callerId: callerId
        }
        sendCommand(eventCommand, responseCallBack)
    }

    function raiseEvent(eventHandlerName, eventType, event, callerId, responseCallBack) {
        let eventCommand = {
            action: 'raiseEvent',
            eventHandlerName: eventHandlerName,
            eventType: eventType,
            event: event,
            callerId: callerId
        }
        sendCommand(eventCommand, responseCallBack)
    }
}
