# Clonar, instalar y conectar Figma Desktop

## 1. Prepara el entorno

Instala Git y Node.js 22.13 o posterior. Comprueba que el mismo usuario que ejecutará Figma y el cliente MCP puede acceder al repositorio y al ejecutable de Node.

```sh
git --version
node --version
npm --version
```

Usa Figma Desktop con la sesión iniciada y un archivo de **Figma Design** en el que puedas editar. Para la primera prueba, abre un borrador nuevo. Figma ofrece aplicaciones oficiales para macOS y Windows. El recorrido de este proyecto se verificó también en el wrapper Figma Linux sobre Arch y Wayland. Los wrappers pueden comportarse de forma distinta al importar un manifiesto o reabrir un archivo. [Descargas de Figma](https://www.figma.com/downloads/) · [Verificación del proyecto](../developer-guide/desktop-verification.md)

## 2. Clona y compila

Copia la URL de clonación del repositorio que te compartieron y sustituye `URL_DEL_REPOSITORIO`. Si te compartieron un repositorio Git como carpeta, también puedes clonar desde su ruta local. Si ya tienes abierta una copia clonada, entra directamente en su raíz, donde están `package.json` y `package-lock.json`.

```sh
git clone "URL_DEL_REPOSITORIO" figma-desktop-mcp-gateway
cd figma-desktop-mcp-gateway
npm ci
npm run build
```

La compilación genera `dist/figma-plugin/manifest.json` para Figma y `dist/mcp.js` para el cliente MCP. `npm ci` instala las dependencias fijadas en el lockfile.

## 3. Genera el código de emparejamiento y arranca el gateway

```sh
npm run setup
npm run start
npm run status
```

`setup` imprime la ruta del manifiesto y el código bajo **Pairing code for the Figma plugin**. Conserva el código para el siguiente paso y trátalo como una credencial local. La configuración del cliente MCP se añade por separado. `start` arranca el proceso compartido en segundo plano. Ver `connectedDocuments: 0` es normal hasta que conectes el panel.

## 4. Importa el plugin y conéctalo

1. Abre el borrador en Figma Desktop. Ve a **Plugins → Development → Import plugin from manifest** y selecciona el manifiesto compilado que imprimió `setup`. Conserva el directorio donde lo importaste.
2. Ejecuta **Figma Desktop MCP Gateway** desde **Plugins → Development**.
3. Para una prueba aislada, abre **Settings**, activa **Test only** y vuelve a **Overview**. Usa el modo de prueba durante todo el ejemplo.
4. Pega el código de emparejamiento en **Pairing code** y pulsa **Connect**. Comprueba **Connected** y el nombre del archivo. El acceso comienza en **Read only**.
5. Ejecuta `node dist/cli.js documents` en la terminal. Busca el borrador por nombre y comprueba `status: "connected"`. El campo `ref` es el `documentRef` que usa el cliente MCP.

La importación se hace en Figma Desktop como plugin de desarrollo local. Las operaciones de diseño usan la sesión y los permisos de Figma que ya tienes en el editor. [Guía oficial de desarrollo de plugins](https://developers.figma.com/docs/plugins/plugin-quickstart-guide/)

## 5. Conecta el cliente y prueba

Sigue la [configuración de clientes](clients.md) y luego la [primera prueba en un borrador](../user-guide/workflows.md#primera-prueba-en-un-borrador). Si quieres comprobar la conexión antes de configurar un cliente de IA, guarda un archivo llamado `consulta.json` con el contenido `{}`, reemplaza `DOCUMENT_REF` por el valor real de `ref` y ejecuta:

```sh
node dist/cli.js execute "DOCUMENT_REF" page_list consulta.json
```

La respuesta tiene las páginas dentro de `value.entries`. Con **Test only**, la lista empieza vacía porque solo devuelve páginas creadas por el plugin durante su ejecución actual. La prueba con MCP añade una página, una capa y un PNG.

La verificación local del código se ejecuta desde la raíz con `npm run format:check`, `npm run lint`, `npm run typecheck` y `npm test`. Estas comprobaciones se pueden ejecutar con Figma cerrado. La [lista de verificación de escritorio](../developer-guide/desktop-verification.md) cubre lo que debes observar dentro del editor.

## Actualizar, cerrar y recuperar una conexión

- Para actualizar una copia clonada, ejecuta `git pull` desde la rama que usas, seguido de `npm ci` y `npm run build`. Cierra y vuelve a ejecutar el plugin para cargar el build. Si el gateway seguía en ejecución, usa `npm run stop` y `npm run start` para cargar también el proceso nuevo. Reinicia el cliente MCP si conserva el adaptador anterior.
- Si cerraste el plugin y quieres recuperar la referencia anterior, abre primero el archivo correcto. En el panel desconectado, pega el `documentRef` en **Workspace → Resume a known reference** y conecta desde **Overview**. Conservas la referencia del archivo. Las páginas de **Test only** se registran por ejecución del plugin, así que crea una página de prueba nueva para la nueva sesión.
- Cierra el panel o pulsa **Disconnect** para liberar ese documento. Usa `npm run stop` para detener todo el gateway local. Los catálogos se conservan en el directorio de datos. Una llamada posterior de un cliente MCP puede volver a arrancar el gateway.

## Comandos de consulta y mantenimiento

Ejecuta los comandos de CLI desde la raíz del proyecto o del runtime. El texto entre corchetes angulares representa valores que debes sustituir.

| Comando                                                                                   | Para qué sirve                                                     |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run status` y `npm run doctor`                                                       | Revisar la conexión, el puerto y el manifiesto generado.           |
| `node dist/cli.js configure` y `node dist/cli.js clients`                                 | Obtener las rutas para configurar un cliente MCP.                  |
| `node dist/cli.js documents` y `node dist/cli.js catalogs`                                | Listar documentos conocidos y catálogos guardados.                 |
| `node dist/cli.js catalog-export <ID>` y `node dist/cli.js catalog-import <archivo.json>` | Obtener el JSON de un catálogo o cargar un archivo exportado.      |
| `node dist/cli.js install-skills <directorio>`                                            | Copiar las guías de agentes a un directorio de skills del cliente. |

## Si algo falla

| Síntoma                                                | Qué comprobar                                                                                                                                                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Figma no muestra el plugin                             | Confirma que estás en Figma Desktop, dentro de un archivo de Design. Selecciona el manifiesto de `dist/figma-plugin`, conserva su carpeta y busca el plugin en **Development**.                                |
| El panel queda en **Disconnected**                     | Ejecuta `npm run doctor`. Comprueba `manifestBuilt`, `manifestPortMatches` y el objeto `gateway`. Verifica que el código se tomó del mismo `setup` y vuelva a abrirse el plugin si actualizaste el manifiesto. |
| El cliente no descubre herramientas                    | Comprueba el ejecutable, el argumento `dist/mcp.js` y las rutas absolutas con `node dist/cli.js configure`. Vuelve a iniciar la sesión del cliente.                                                            |
| El cliente ve el gateway, pero no encuentra el archivo | Comprueba que **Overview** muestra **Connected** para el archivo correcto. Usa `figma_workspace_list` y vuelve a abrir el panel en el archivo pendiente si cambiaste de pestaña.                               |
| `PERMISSION_DENIED`                                    | Comprueba **Document access**, **Pause AI** y tus permisos de edición de Figma. En **Test only**, crea la página desde el plugin en la sesión actual y conserva ` - prueba IA` en el nombre.                   |
| `FONT_UNAVAILABLE`                                     | Usa `figma_text_fonts` para elegir una pareja de familia y estilo disponible en Figma.                                                                                                                         |
| Puerto ocupado                                         | El puerto normal es `18767`. Si debes cambiarlo, recompila y reimporta el manifiesto con `FIGMA_GATEWAY_PORT`; configura el mismo puerto para el gateway y el cliente MCP.                                     |

Configura el puerto y el directorio de datos antes de compilar o arrancar cuando uses valores personalizados. `FIGMA_GATEWAY_HOME` selecciona el directorio de datos, que por defecto es `~/.figma-desktop-mcp`. `FIGMA_GATEWAY_TIMEOUT` ajusta el tiempo de espera del gateway en milisegundos, con un valor normal de 45 000. Usa las mismas variables en la terminal y en el cliente MCP. [Seguridad y datos locales](../../SECURITY.md)

## Instalar desde el paquete local

Si te entregaron el archivo del runtime, descomprímelo, entra en `runtime/` y ejecuta:

```sh
npm ci --omit=dev
node dist/cli.js setup
node dist/cli.js start
```

Importa el manifiesto incluido en `runtime/dist/figma-plugin`. Si te entregaron un ZIP separado del plugin, descomprímelo antes de importar su manifiesto y comprueba que corresponda a la misma versión y puerto del runtime. Configura el cliente con `node dist/cli.js configure` desde `runtime/`.
