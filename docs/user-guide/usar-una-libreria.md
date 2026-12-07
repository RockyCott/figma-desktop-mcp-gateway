# Crear un ejemplo con una librería publicada

En este recorrido, el diseñador localiza dos componentes publicados y el asistente construye un frame que los usa como instancias nativas. El ejemplo sigue la prueba realizada con **Babilio UI Kit**, usando **Input group** para un adjunto y **Date picker** para una fecha. Puedes sustituirlos por cualquier par de componentes de una librería a la que tengas acceso.

## 1. Prepara el archivo de destino

1. Abre un borrador de **Figma Design**. Ejecuta el plugin con **Test only** activo y emparéjalo.
2. Pide al cliente MCP que ejecute `figma_workspace_list` y confirma el `documentRef` del borrador.
3. En **Overview**, activa **Read and create**. Pide al asistente que cree `Babilio UI Kit - prueba IA` mediante `figma_page_create`. Comprueba que Figma cambió a esa página y guarda su ID. La página debe crearla el plugin para que el modo de prueba la reconozca.

## 2. Habilita la librería en Figma

En el borrador, abre **Assets → Manage libraries**, busca **Babilio UI Kit** y pulsa **Add to file** si la librería aún no está habilitada. Busca **Input group** y **Date picker** dentro de esa librería. Comprueba su origen en los detalles de cada componente. Necesitas acceso de lectura a la librería publicada y permiso para editar el borrador. [Añadir una librería a un archivo](https://help.figma.com/hc/en-us/articles/1500008731201-Add-or-remove-a-library-from-a-design-file)

## 3. Identifica una clave publicada para cada componente

Si ya tienes un catálogo sincronizado con una clave válida, busca la entrada con `figma_catalog_search`. Si estás empezando o quieres una variante exacta, usa una instancia de referencia:

1. En **Assets**, abre **Input group** y selecciona **Insert instance**. Déjalo seleccionado en la página de prueba.
2. Pide al asistente que lea la selección con `figma_selection_get` y que inspeccione el ID devuelto con `figma_node_inspect`. En `result.value.root.component` debe encontrar `key`, `remote: true` y el nombre del componente principal o variante. Guarda la clave en el contexto de la tarea.
3. Repite la operación para **Date picker**. En la prueba se usaron la variante predeterminada de **Input group** y la variante **Año + días** de **Date picker**.

Este paso da al plugin la referencia que necesita para importar el componente. El buscador de **Assets** de Figma permite explorar visualmente la librería. Una clave extraída de una instancia o catálogo sirve para solicitar la importación y sigue sujeta al acceso de la cuenta de Figma. [Insertar instancias en Figma](https://help.figma.com/hc/en-us/articles/360039150173-Create-and-insert-component-instances) · [API de importación de componentes](https://developers.figma.com/docs/plugins/api/figma/#team-library)

## 4. Construye la muestra por MCP

Después de obtener las dos claves, puedes darle este mensaje al asistente:

> En la página «Babilio UI Kit - prueba IA» del borrador que acabamos de verificar, crea un frame editable llamado «Solicitud operativa». Deja espacio para dos tarjetas en Auto Layout. La tarjeta «Adjunto» debe usar la clave publicada de Input group y «Fecha de registro» la de Date picker. Inserta cada instancia con `figma_component_use` dentro de su tarjeta. Conserva sus variantes, verifica que ambas apunten a los componentes publicados que inspeccionamos y exporta el frame en PNG.

El asistente crea el frame y las tarjetas con `figma_node_create`, o prepara el layout con `figma_design_screen`. Cada tarjeta devuelve un ID distinto que se usa como `parentId`. Estos son los argumentos de `figma_component_use` para una inserción. Sustituye la referencia, el ID de la tarjeta y la clave por los valores que devolvió tu sesión:

```json
{
  "documentRef": "doc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "params": {
    "parentId": "2:20",
    "key": "CLAVE_PUBLICADA_OBTENIDA_DE_LA_INSTANCIA",
    "name": "Input group"
  }
}
```

Usa la misma referencia de documento al insertar **Date picker**, con el ID de su tarjeta y su propia clave. Las instancias que insertaste manualmente sirven como referencias. Las que debe entregar el asistente son las que quedaron dentro del frame nuevo.

## 5. Comprueba el resultado en el editor

- En **Layers**, confirma que dentro de «Solicitud operativa» estén las instancias de **Input group** y **Date picker**.
- Pide `figma_node_inspect` para cada ID creado por `figma_component_use`. Comprueba `type: "INSTANCE"`, `component.remote: true` y que `component.key` coincida con la clave original. El panel de propiedades de Figma debe seguir mostrando la librería y las opciones de variante.
- Abre el PNG de `figma_export_node` para comprobar que los componentes caben en el frame. Si hace falta cambiar el layout, inspecciona sus contenedores y autoriza **Read and edit** para ajustar solo las capas del ejemplo.

### Si un componente no se puede importar

| Caso                                                        | Qué hacer                                                                                                                                                                                                                                       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| El kit no aparece en **Assets**                             | Busca en **Manage libraries**. Verifica que la librería esté publicada, que tengas acceso y que la hayas añadido al borrador.                                                                                                                   |
| La búsqueda devuelve varios componentes con el mismo nombre | Abre los detalles de **Assets**, confirma el origen, elige la variante que necesitas e inspecciona una nueva instancia de referencia.                                                                                                           |
| `COMPONENT_NOT_IMPORTABLE`                                  | Comprueba que pasaste `component.key` del componente principal. El `nodeId` de la instancia y el ID de un conjunto de variantes son referencias distintas. Si la publicación o los permisos cambiaron, vuelve a elegir un componente accesible. |
| El componente es local al archivo fuente                    | Si necesitas un vínculo reutilizable entre archivos, comprueba con el equipo qué componentes se publican. En el mismo archivo, `figma_component_use` también acepta `componentId` de un componente local.                                       |
| Figma lista el componente, pero el asistente no lo ve       | Inserta la referencia en la página de prueba activa. Confirma el `documentRef` y ejecuta `figma_selection_get` con esa instancia seleccionada.                                                                                                  |

## Guardar un catálogo para el próximo uso

Si puedes abrir el archivo fuente y tienes autorización para catalogarlo, ejecuta el plugin allí con **Read only**. Para catalogar páginas existentes de la librería, usa la sesión normal del plugin con **Test only** desactivado. Identifica las páginas de componentes con `figma_page_list` y sincronízalas con `figma_catalog_sync`, pasando el `documentRef` del archivo fuente y sus `pageIds`. Guarda el `catalogId`.

En la próxima sesión puedes buscar por nombre con `figma_catalog_search` aunque el archivo fuente esté cerrado. Revisa el origen, la fecha de extracción y la importabilidad de la entrada. Usa el `documentRef` del **destino** al crear la instancia. El catálogo contiene metadatos y claves y Figma verifica el permiso de importación de cada clave.
