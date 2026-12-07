# Instala el plugin y conecta tu IA

Haz los pasos 1 a 4 una vez por computadora. Para incorporar otro archivo de Figma, ábrelo, ejecuta el plugin y repite el paso 3.

## 1. Descarga y prepara el proyecto

Necesitas **Figma Desktop**, **Node.js 22.13 o posterior** y un asistente que pueda usar herramientas locales en tu computadora. Esta guía usa Codex en la app de escritorio de ChatGPT. También puedes usar [otro asistente compatible](clients.md).

- **Descargar como carpeta.** Abre el repositorio en GitHub, pulsa **Code → Download ZIP** y descomprime el archivo en una ubicación que puedas conservar. [Repositorio en GitHub](https://github.com/RockyCott/figma-desktop-mcp-gateway)
- **Clonar con Git.** Si tienes Git instalado, abre una terminal y pega estas líneas por separado. Si el repositorio te pide iniciar sesión, usa una cuenta con acceso.

  ```sh
  git clone https://github.com/RockyCott/figma-desktop-mcp-gateway.git
  cd figma-desktop-mcp-gateway
  ```

Si descargaste el ZIP, abre una terminal en la carpeta que contiene `package.json`. En Windows, abre la carpeta, haz clic en la barra de dirección, escribe `powershell` y pulsa Enter. En macOS, escribe `cd` seguido de un espacio en Terminal, arrastra la carpeta a esa ventana y pulsa Enter.

Pega este comando y pulsa Enter. La primera ejecución necesita conexión a internet para obtener las dependencias.

```sh
npm run local
```

Al terminar, la terminal muestra dos datos:

| Texto que aparece                                          | Qué haces con él                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Archivo para importar en Figma Desktop (manifest.json)** | Usa la ruta para encontrar el archivo del paso 2. Está dentro de `dist/figma-plugin`. |
| **Código de conexión para el plugin de Figma**             | Copia solo la línea del código. La pegarás en el panel de Figma, en el paso 3.        |

Puedes minimizar la terminal cuando termine. El conector queda ejecutándose en segundo plano. Si aparece «comando no encontrado» al escribir `npm`, instala Node.js y vuelve a abrir la terminal. [Descargar Node.js](https://nodejs.org/en/download)

## 2. Importa el plugin en Figma Desktop

1. Abre **Figma Desktop** y crea un archivo de **Figma Design** en tus borradores para hacer la primera prueba.
2. Haz clic derecho en una zona vacía del lienzo.
3. Entra en **Plugins → Development → Import plugin from manifest**. Si tu interfaz está en español, busca **Plugins → Desarrollo → Importar plugin desde el manifiesto**.
4. Abre la carpeta `dist`, entra en `figma-plugin`, selecciona **manifest.json** y pulsa **Abrir**.
5. Vuelve a hacer clic derecho en el lienzo y elige **Plugins → Development → Figma Desktop MCP Gateway**. Verás el panel **Figma Gateway** dentro de Figma.

Figma muestra el recorrido de importación en su [guía oficial con imágenes](https://help.figma.com/hc/en-us/articles/38457121114263-Create-a-Figma-Design-plugin-with-the-Figma-MCP-server-and-agentic-tools).

## 3. Conecta el archivo abierto

1. En **Inicio → Código de conexión**, pega el código de la terminal. Si cerraste la terminal, vuelve a abrirla en la carpeta del proyecto y ejecuta `npm run setup` para verlo otra vez.
2. Si es tu primera prueba, marca **Probar solo en páginas nuevas, sin tocar mi diseño**. Puedes marcar **Recordar el código en este dispositivo** para que el campo aparezca rellenado al volver a abrir el plugin.
3. Pulsa **Conectar este archivo**. Arriba a la derecha debe aparecer **Conectado** y debajo verás el nombre del archivo y la página de Figma que tienes abierta.

![Panel inicial. Se ven el campo Código de conexión, las opciones de recordar y probar, y el botón Conectar este archivo](../images/conectar-archivo.png)

## 4. Añade la conexión en tu asistente

1. En Figma, abre **Inicio → Configurar mi asistente**. Verás los campos **Comando** y **Argumento**, cada uno con su botón para copiar.
2. En la **app de escritorio de ChatGPT con Codex**, abre **Configuración → MCP servers → Add server**. En español, busca **Servidores MCP → Añadir servidor**.
3. Escribe el nombre **figma-gateway** y elige el tipo **STDIO**.
4. Pega **Comando** en el campo **Command** y **Argumento** como un solo elemento en **Arguments**. Copia cada campo por separado desde Figma.
5. Guarda, pulsa **Restart** en el asistente y abre un chat nuevo en **Codex** en el mismo equipo. Puedes escribir `/mcp` en el cuadro del mensaje para comprobar que aparece **figma-gateway**. [Configuración oficial de servidores MCP en la app](https://learn.chatgpt.com/docs/extend/mcp?surface=app#configure-in-the-chatgpt-desktop-app)

| Campo                     | Ejemplo para orientarte                                        |
| ------------------------- | -------------------------------------------------------------- |
| Nombre                    | `figma-gateway`                                                |
| Tipo                      | `STDIO`                                                        |
| Command                   | `C:/Program Files/nodejs/node.exe`                             |
| Arguments, una sola línea | `C:/Users/Ana/Documents/figma-desktop-mcp-gateway/dist/mcp.js` |

![Panel con los campos Comando y Argumento listos para copiar al asistente](../images/configurar-asistente.png)

Si necesitas recuperar las rutas desde la terminal, ejecuta `node dist/cli.js configure`. La salida incluye `command` y el único elemento de `args`.

En Figma, deja abierto el panel. Pulsa **Copiar mensaje de prueba** y pégalo en el chat. La IA debe responder con el nombre de tu borrador conectado. Es normal que todavía diga que no hay copias guardadas. Si tu asistente pide permiso para consultar Figma, comprueba que la herramienta sea de **figma-gateway**.

Continúa con la [primera prueba en un borrador](../user-guide/workflows.md#primera-prueba-en-un-borrador). Si ya conectaste el asistente una vez, puedes reutilizarlo para todos los archivos que vayas incorporando.

## Cuando vuelvas a usarlo

| Si ves…                                                            | Haz esto                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sin conectar** en Figma                                          | Desde la carpeta del proyecto ejecuta `npm run start`, vuelve al panel y pulsa **Conectar este archivo**. Si el campo está vacío, recupera el código con `npm run setup`.                                                                                                       |
| **Esperando a tu IA**                                              | Abre el asistente local y envía el mensaje de prueba. Si no identifica Figma, revisa en sus ajustes que **figma-gateway** esté habilitado y abre un chat nuevo.                                                                                                                 |
| El asistente ve la copia, pero no encuentra un archivo para editar | Abre ese archivo en Figma Desktop, ejecuta el plugin allí y vuelve a conectarlo.                                                                                                                                                                                                |
| Volviste al mismo archivo y quieres actualizar la misma copia      | Si Figma reconoce el archivo verás **Actualizar copia para la IA** al elegir las mismas páginas. Si crea una conexión nueva, usa la referencia original como se explica en [Volver a vincular el mismo archivo](../user-guide/workflows.md#volver-a-vincular-el-mismo-archivo). |
| Descargaste una versión nueva                                      | Cuando termine el trabajo en Figma, ejecuta `npm run stop` y luego `npm run local` en la carpeta actualizada. Cierra y vuelve a abrir el panel. Si cambiaste de carpeta, vuelve a importar el manifiesto y actualiza las rutas del asistente.                                   |

Los chats que se ejecutan solo en la nube necesitan una integración remota. La instalación de esta guía conecta Figma con un asistente que se ejecuta en tu computadora. [Clientes compatibles](clients.md)

## Si recibiste un paquete local compilado

Descomprime el paquete y abre una terminal en `runtime/`. Ejecuta `npm ci --omit=dev`, `node dist/cli.js start` y `node dist/cli.js setup`. Importa el `manifest.json` dentro de `runtime/dist/figma-plugin` y sigue desde el paso 3. Consulta el [diagnóstico para desarrolladores](../developer-guide/desktop-verification.md) si necesitas revisar el puerto o el runtime.
