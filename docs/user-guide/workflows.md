# Usar el plugin en Figma Desktop

## Primera prueba en un borrador

Completa la [instalación](../installation/local.md) y la [configuración del cliente MCP](../installation/clients.md). Abre el borrador en Figma Desktop, ejecuta el plugin con **Test only** activo y verifica que el panel muestre **Connected**.

| Paso                     | Qué haces                                                                                                                                                                                                                                 | Qué deberías ver                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1. Identifica el archivo | Pide al asistente que ejecute `figma_workspace_list` y te muestre el nombre, `documentRef` y estado del borrador.                                                                                                                         | El borrador esperado aparece con `status: "connected"`.                       |
| 2. Autoriza creación     | En **Overview → Document access**, elige **Read and create**.                                                                                                                                                                             | El panel muestra el modo nuevo.                                               |
| 3. Crea la página        | Pide al asistente que ejecute `figma_page_create` con el nombre `Primer flujo - prueba IA`.                                                                                                                                               | Figma crea y activa esa página en el borrador. La herramienta devuelve su ID. |
| 4. Crea capas editables  | Pide un frame `Prueba del gateway` de 420 × 160 con Auto Layout vertical y un texto que diga «Conexión verificada». El asistente usa `figma_node_create` con el ID de página como `parentId`, luego el ID del frame como padre del texto. | En **Layers** ves el frame y el texto por separado.                           |
| 5. Revisa el resultado   | Pide `figma_node_inspect` para confirmar el texto y `figma_export_node` en PNG para revisar el frame.                                                                                                                                     | Obtienes los IDs de las capas y una imagen del resultado.                     |

Puedes pegar este mensaje en el cliente MCP después de activar **Read and create**:

> Usa Figma Desktop MCP Gateway. Lista los documentos conectados y elige el borrador que tengo abierto. Si hay varios candidatos, pídeme el nombre exacto. Crea una página llamada «Primer flujo - prueba IA». Solo en esa página, crea un frame de 420 × 160 con Auto Layout vertical y el texto editable «Conexión verificada». Inspecciona el frame, exporta un PNG y dime el nombre de la página y el ID del frame.

Para una prueba más amplia, sigue [el ejemplo editable de administración](../../examples/mockups/README.md) o pasa directamente a [reutilizar una librería publicada](usar-una-libreria.md).

## Elige el documento y el permiso adecuado

Abre el plugin en el archivo de destino. `figma_workspace_list` muestra los archivos conocidos y su estado. Usa el `documentRef` del archivo conectado. Luego usa `figma_page_list` y `figma_node_search` para encontrar los IDs locales de página y capa. Una selección también sirve como punto de partida con `figma_selection_get`.

| Acceso en el panel             | Para qué sirve                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Read only**                  | Inspeccionar páginas, capas y selecciones, validar un layout con `dryRun: true` y exportar PNG. Es el modo inicial.                 |
| **Read and create**            | Crear páginas, frames, textos e instancias. Usa este modo para los ejemplos en un borrador.                                         |
| **Read and edit**              | Editar y reorganizar capas existentes, cambiar de página y pedir que el asistente enfoque una selección.                            |
| **Full access with approvals** | Preparar una eliminación. La persona revisa el plan en **Approvals** de Figma y el cliente que lo preparó ejecuta el plan aprobado. |

**Test only** restringe las operaciones dirigidas a páginas o capas a las páginas que el plugin creó durante su ejecución actual con el sufijo ` - prueba IA`. Las operaciones sobre estilos y variables de todo el archivo quedan fuera de este modo. Para trabajar en un archivo real, desconecta, desactiva **Test only**, vuelve a conectar e indica al asistente el archivo, la página y las capas concretas que puede tocar. Usa **Pause AI** si necesitas detener nuevas operaciones mientras revisas el lienzo.

## Pedir un trabajo real

- **Inspeccionar.** «En el archivo Portal interno, revisa el frame que tengo seleccionado. Identifica su Auto Layout, componentes y estilos, y dime qué cambiarías». El asistente parte de `figma_selection_get` y `figma_node_inspect`.
- **Crear con un sistema de diseño.** «En el borrador, crea una pantalla de solicitud operativa usando el selector de fecha y el grupo de adjuntos de nuestra librería. Pídeme las referencias que necesites para identificar los componentes publicados». Sigue [el recorrido con una librería](usar-una-libreria.md).
- **Editar.** «En la página Checkout, ajusta el espaciado del frame seleccionado a 24 y conserva sus instancias. Exporta un PNG para revisar el cambio». Identifica los IDs de destino antes de editar. Si la operación propone eliminar capas, revisa el plan en **Approvals**.
- **Consultar un catálogo sin abrir el archivo fuente.** «Busca el componente de paginación en el último catálogo del sistema de diseño». El cliente puede usar `figma_catalog_list` y `figma_catalog_search`. Para insertar una entrada del catálogo, confirma que Figma permite importarla en el archivo de destino.

Para pantallas complejas, pide primero `figma_design_screen` con `dryRun: true`, revisa el plan y luego permite la ejecución. Ese paso valida la especificación, las fuentes y la estructura. Las claves de las instancias publicadas se comprueban cuando Figma realiza la importación.

## Exportar y revisar

Con `figma_export_node`, pasa el `nodeId` del frame y `format: "PNG"`. Inspecciona también las capas si necesitas saber si el resultado conserva instancias editables. Si tu cliente no muestra imágenes, puedes guardar la exportación desde la terminal con las referencias reales:

```sh
node dist/cli.js export "DOCUMENT_REF" "FRAME_ID" PNG
```

El comando devuelve la ruta local en `path`. Si la exportación excede los límites, reduce `scale` en `figma_export_node` o exporta una sección más pequeña.

## Recuperar una sesión o un cambio pendiente

Al cambiar de archivo o cerrar el panel, es posible que tengas que volver a ejecutar el plugin. Abre el documento correcto y recupera su referencia con [Workspace → Resume a known reference](../installation/local.md#actualizar-cerrar-y-recuperar-una-conexión). Un catálogo sincronizado se puede consultar incluso si su documento fuente está desconectado.

Si una escritura devuelve `OPERATION_STATE_UNKNOWN`, usa `figma_operation_status` con el ID disponible y revisa el lienzo. Determina si el cambio ya se aplicó antes de volver a pedirlo. Para una eliminación, el plan caduca a los dos minutos y se usa una sola vez. Si cambia el estado del archivo, prepara y revisa un plan nuevo.
