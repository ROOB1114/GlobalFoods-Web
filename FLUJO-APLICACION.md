# Flujo de la aplicación

## Vista general

La aplicación inicia en una pantalla de autenticación y, una vez validado el acceso, dirige al usuario al panel principal del sistema. Desde allí se puede navegar entre los distintos módulos funcionales del negocio.

```mermaid
flowchart TD
    A[Usuario ingresa a la app] --> B{¿Tiene sesión activa?}
    B -- No --> C[Login]
    C --> D[Enviar usuario y contraseña a la API]
    D --> E{¿Credenciales válidas?}
    E -- No --> C
    E -- Sí --> F[Panel principal]

    F --> G[Menú lateral]
    G --> H[Usuarios]
    G --> I[Ventas] 
    G --> J[Almacen]
    G --> K[Reparto]
    G --> L[Administración]

    H --> H1[Ver lista de usuarios]
    H1 --> H2[Crear / editar / eliminar usuario]

    I --> I1[Gestionar pedidos y ventas]
    J --> J1[Control de inventario]
    K --> K1[Seguimiento de entregas]
    L --> L1[Configuración y administración]

    F --> R[Cerrar sesión]
    R --> C
```

## Flujo actual implementado

La base actual del sistema tiene estas rutas principales:

- `/` → redirige a `/inicio-sesion`
- `/inicio-sesion` → pantalla de acceso
- `/panel` → panel principal de la app
- `/usuarios` → vista de administración de usuarios
- `/pedidos` → lista de todos los pedidos (desde "Pedidos" en el menú lateral)
- `/pedidos/nuevo` → captura y registro de un pedido (desde el botón "Nuevo Pedido" del panel o de la lista de pedidos)
- `/pedidos/:id` → detalle de un pedido (desde su fila o su folio en la lista)
- `/pedidos/:id/editar` → edición de un pedido Pendiente (desde "Editar pedido" en el detalle; solo perfiles con permiso)
- `/reparto` → pantalla del repartidor (CU-10); es la única que ve ese perfil

## Lógica funcional por pantalla

### 1. Inicio de sesión

- `InicioSesionVista.vue` envía `usuario` y `contrasena` a `POST /api/auth/login`.
- La API consulta SQL Server y, si las credenciales son válidas, devuelve un `accessToken`.
- La interfaz guarda el token y dirige al usuario al panel; si hay un error, muestra el mensaje recibido.
- La respuesta trae `tipoUsuario`, que decide el menú y los permisos (`obtenerRolUsuario()` lo pasa a minúsculas):
  - `administrador`: todo el sistema (por ahora conserva también Reparto y todas las acciones de pedidos).
  - `asesorventas`: la asesora de ventas (Inicio, Pedidos, Clientes y Reportes). Las cuentas viejas llegan como `empleado`; es un alias y la web lo convierte a `asesorventas`.
  - `repartidor`: solo Reparto.
  - `cliente`: Inicio y Pedidos (solo los suyos).
  - `reporte` / `reportes`: solo Reportes.
  - Cualquier otro tipo (o ninguno) no recibe nada de administrador: solo ve Inicio y el enrutador lo regresa ahí si intenta otra ruta.
- Al crear o editar usuarios, los tipos son Administrador, Asesor de ventas (`AsesorVentas`), Repartidor y Reporte.

### 2. Panel principal

- Después del acceso, el usuario llega al panel principal.
- Este módulo central organiza la navegación entre áreas.
- El diseño principal se construye con un layout común compuesto por encabezado, navegación lateral y contenido.

### 3. Usuarios

- La vista de usuarios muestra una tabla con datos de ejemplo.
- Se presentan campos como tipo, nombre, usuario, teléfono, estado y acciones de edición o eliminación.
- Actualmente representa una maqueta funcional de la gestión administrativa.

### 4. Nuevo pedido (módulo de ventas)

- `NuevoPedidoVista.vue` se divide en tres pasos y un resumen lateral que se queda fijo al desplazar. En pantallas de menos de 900 px, el resumen va debajo del formulario.
- Se abre desde Inicio o desde Pedidos y regresa a esa pantalla: la flecha de regresar, Cancelar, Descartar y el botón que aparece después de registrar ("Ir al inicio" o "Ir a Pedidos"). La ruta de navegación y el menú lateral también marcan el origen. Si se entra directo por la URL, regresa a Pedidos.
- **Cliente**:
  - Al hacer clic en el buscador (o con la flecha abajo) se despliega la lista de todos los clientes activos, por nombre. Al escribir, la lista se reduce al instante desde la primera letra, sin importar acentos ni mayúsculas: primero los que empiezan con lo escrito y después los que lo contienen. La lista sale de `GET /api/clientes/activos`, se pide una vez y se filtra en el navegador. Si la API agrega el teléfono, también se busca por él.
  - Enter elige la opción resaltada, o el cliente si solo queda uno.
  - La lista se recorre con flechas, Enter y Escape.
  - Al elegir el cliente se cargan sus sucursales activas. Si tiene una, se selecciona sola; si tiene varias, se elige en la lista; si no tiene, se avisa y solo se puede registrar con recolección. La sucursal es obligatoria a domicilio; en recolección no se pide.
  - Los clientes nuevos no se dan de alta aquí.
- **Productos**:
  - Salen del inventario real.
  - Cada renglón lleva cantidad en kg con − / + o captura directa.
  - Si la cantidad supera lo disponible, el renglón se marca al instante.
- **Entrega**:
  - Modalidad: Entrega a domicilio o Recolección en congeladora.
  - No se captura fecha de entrega: se llena al registrar el pago (en el detalle del pedido o en el sistema interno).
  - A domicilio se entrega siempre en la dirección registrada de la sucursal elegida: se muestra de solo lectura con un enlace "Ver en Maps" y no se puede escribir otra. Si la sucursal no tiene dirección, no se puede registrar a domicilio hasta que se capture en las sucursales del cliente. No se capturan referencias.
  - Recolección no pide sucursal: muestra el punto de recolección (Proceso Conservación y Comercio (Global Foods)) con un enlace "Ver en Maps".
  - No se elige método de pago: todo pedido nuevo se crea como Pendiente y cambia a Efectivo o Crédito o transferencia al registrar el pago, en el detalle del pedido o en el sistema interno.
  - Las observaciones son opcionales, de máximo 250 caracteres.
- Al registrar se valida todo y el foco va al primer error. Si todo es válido, se confirma el resumen antes de enviar.
- El registro usa `POST /api/pedidos` y manda siempre `MetodoPago` en 0 (pendiente) y en `Fecha` el día en que se crea. A domicilio, `IdSucursal` es la sucursal elegida; en recolección va en 0. La modalidad viaja al inicio de `Observaciones` (`A domicilio · notas` o `Recolección en congeladora · notas`), porque la API no tiene campo para ella. Los pedidos anteriores y los de la app móvil pueden traer además `Ref: …`: se muestra como parte de las observaciones y se conserva al editar. El folio es `#` y el `Id` del pedido creado.
- Al registrarse, el modal muestra el folio y una invitación a comunicarse con el asistente de Telegram para información sobre el pedido (enlace "Abrir en Telegram" a `https://t.me/GlobalFoodsMexicobot`, en otra pestaña; la dirección está en `asistente.ts`).

```mermaid
flowchart TD
    A[Inicio o Pedidos: Nuevo pedido] --> B[Capturar cliente, sucursal, productos y entrega]
    B --> C[Registrar pedido]
    C --> D{"¿Datos válidos?"}
    D -- No --> E[Mostrar errores y enfocar el primero] --> B
    D -- Sí --> F["Modal: ¿Confirma el registro del pedido por $total?"]
    F -- Corregir --> B
    F -- Confirmar --> G[POST /api/pedidos]
    G -- Error --> H[Aviso: No fue posible registrar el pedido] --> B
    G -- "Sin conexión o 10 s sin respuesta" --> L[Aviso: No es posible conectar con el servidor] --> B
    G -- 401 --> M[Inicio de sesión: Su sesión expiró]
    G -- Éxito --> I["Pedido #folio registrado correctamente + invitación al asistente de Telegram"]
    I -- Registrar otro pedido --> B
    I -- "Ir al inicio o Ir a Pedidos" --> A
    B -- Cancelar o salir con datos --> J{"¿Descartar el pedido?"}
    J -- Seguir capturando --> B
    J -- Descartar --> K[Ruta elegida]
```

### 5. Pedidos (módulo de ventas)

- **Lista** (`PedidosVista.vue`): todos los pedidos de `GET /api/pedidos`, del más reciente al más antiguo, en páginas de 10.
  - Un clic en cualquier parte de la fila abre el detalle; con Ctrl/Cmd + clic, en otra pestaña. Si se está seleccionando texto de la fila, no navega. El folio sigue siendo un enlace, para llegar con el teclado o abrirlo en otra pestaña con clic central.
  - Filtros por estado (Todos, Pendiente, Surtido, En reparto, Entregado, Cancelado), cada uno con su conteo según la búsqueda y las fechas.
  - Búsqueda por folio o nombre del cliente, sin importar acentos ni mayúsculas, y rango Desde / Hasta sobre la fecha de registro.
  - El buscador funciona como el de Nuevo pedido: al hacer clic se despliegan los clientes que tienen pedidos, con cuántos tiene cada uno, y al escribir la lista se reduce. Elegir un cliente deja solo sus pedidos; volver a escribir regresa a buscar por folio o nombre.
  - La columna Entrega es la fecha de entrega que regresa la API (`FechaEntrega`, se llena al registrar el pago); mientras no la tenga, "—".
  - La modalidad sale de leer `Observaciones`, que también entiende los pedidos anteriores y los de la app móvil (traen `Entrega dd/mm/aaaa` después de la modalidad; esa fecha se ignora). Si el texto no empieza con una modalidad, se muestra "—".
  - Un pedido con `IdSucursal` 0 es de recolección aunque `Observaciones` no lo diga: en lugar de la sucursal se ve "Recolección en congeladora".
  - La columna Método de pago muestra Pendiente, Efectivo o Crédito o transferencia, igual que el detalle ("—" si la API no lo trae).
- **Detalle** (`DetallePedidoVista.vue`): barra de avance de los cuatro estados, cliente y entrega, y productos con su total. La fecha de entrega sale del mismo campo de la API que la lista. A domicilio, la dirección de entrega lleva su enlace "Ver en Maps"; en recolección se muestra el punto de recolección con su enlace "Ver en Maps"; si además es `IdSucursal` 0, la sucursal dice "Recolección en congeladora". Si el folio no existe, se avisa con un enlace de regreso a la lista.
- Acciones del detalle, según la Tabla 2 del documento (más el administrador, que por ahora conserva todas): "Editar pedido" (asesora, perfil `asesorventas`) en Pendiente, "Registrar pago" en En reparto (o en Surtido si es de recolección; o en Entregado sin pago, solo para la asesora) y "Cancelar pedido" (asesora y administrador) en Creado o Surtido. "Registrar pago" es de la asesora (CU-11). "Nuevo pedido" solo lo ven la asesora y el cliente (CU-05). Las tres consultan antes el pedido con `GET /api/pedidos/:id`. Editar y cancelar, si el estado todavía lo permite, lo vuelven a mandar completo con `PUT /api/pedidos/:id` (el método de pago y la fecha de entrega, si la API los regresa, se reenvían con el mismo nombre de campo, salvo lo que cambia la acción); registrar pago usa su propia ruta (ver abajo). Si el estado ya no lo permite, no se manda nada y se avisa por qué.
- Cancelar pedido (CU-07): solo en Creado o Surtido; un pedido En reparto no se cancela (si la entrega falla, regresa a Surtido). Pide el motivo (El cliente desistió, Producto no disponible, Datos incorrectos, Entrega no realizada u Otro; con Otro, también la descripción, máximo 250) y confirma; avisa si almacén ya surtió. Manda el mismo pedido con Estatus 5 y el motivo en `MotivoCancelacion` (obligatorio), que queda en la bitácora y sale en Reportes. El pedido no se borra: queda Cancelado, con su propia píldora en los filtros y un aviso en el detalle en lugar de la barra de avance.
- Registrar pago: en En reparto, o en Surtido solo si es de recolección (un pedido a domicilio sale antes a reparto, Tabla 1), igual que "Registrar entrega" de la app móvil. La ventana muestra el total a cobrar y pide cuánto se recibió en Efectivo (empieza con el total); lo que falte se pasa solo a Tarjeta o transferencia. Debajo dice si cuadra ("Cuadra con el total · Pago: Efectivo") o cuánto falta o sobra; si no cuadra, no deja registrar. Con los dos montos es pago mixto ("Pago: Mixto"). Debajo de los montos va el campo **Referencia** (RN-12, RF-VEN-01): es obligatorio cuando el monto en Tarjeta o transferencia es mayor que cero (pago con tarjeta o mixto) y opcional si todo fue en efectivo; si falta, no deja registrar y debajo del campo dice "Capture la referencia de la transferencia." Se puede adjuntar el comprobante de entrega (foto del recibo firmado; elegir o arrastrar una imagen), que es opcional. Al elegirla, el navegador la convierte a JPEG y le baja calidad o tamaño hasta que pese 2 MB (MiB) o menos, que es lo que acepta la API; mientras, dice "Preparando la foto…" y no deja registrar. Si el navegador no puede leer la imagen (p. ej. un formato que no soporta), lo avisa y pide otra foto. También se pueden editar las observaciones (máximo 250), p. ej. para anotar una entrega parcial.
- Cierre de un pedido ya Entregado (CU-11): la API acepta el pago de un pedido Entregado (Estatus 4) que todavía no tiene pago, solo si lo registra la asesora (`asesorventas`); si ya tenía pago responde 409. Por eso el detalle muestra "Registrar pago" en un pedido Entregado solo con el perfil `asesorventas` y si el pedido no trae método de pago (`MetodoPago` null o 0); al administrador no se le muestra, porque la API se lo rechaza. En ese caso la ventana avisa "Se registrará el pago; el pedido ya está Entregado." y al terminar dice "Pago registrado. El pedido #id ya cuenta con cierre comercial." El cobro al entregar (En reparto → Entregado) no cambia.
- Al registrar, `registrarPago()`:
  1. Consulta el pedido (`GET /api/pedidos/:id`) y revisa que todavía se pueda cobrar (incluido el cierre de un Entregado sin pago por la asesora), que los montos sumen su total y que traiga la referencia si hubo tarjeta o transferencia. Si el pedido ya está Entregado y tiene pago: "El pedido #id ya cuenta con cierre comercial."
  2. Solo si se cambiaron las observaciones: `PUT /api/pedidos/:id` con el pedido completo, el **mismo** Estatus y las observaciones nuevas (conservando la modalidad al inicio). Si la API lo rechaza, se muestra su mensaje y el pago no se registra.
  3. Solo si hay foto: `POST /api/archivos` como `multipart/form-data`, con la imagen en el campo `archivo`; la respuesta trae `IdComprobante`. Si la subida falla, el pago no se registra, se avisa y la ventana sigue abierta para reintentar o quitar la foto.
  4. `POST /api/pagos-pedidos-app` con `IdPedido`, `TipoPago` (1 efectivo, 2 tarjeta o transferencia, 3 mixto; nunca 0), `MontoEfectivo`, `MontoTarjeta` (en efectivo la tarjeta va en 0 y al revés; juntos suman el total), `FechaPago` (hoy, `aaaammdd`), `IdComprobante` solo si se subió foto y `ReferenciasPago` solo si se escribió una referencia. No se manda el usuario: la API lo toma del token. Esta ruta registra el pago y deja el pedido Entregado.
- Al terminar: "Pago registrado. El pedido #id quedó Entregado." y se recarga el pedido.
- Los pedidos traen `ReferenciasPago`; el detalle la muestra como "Referencia de pago", junto al método de pago (solo si tiene).
- Con el pedido Entregado, el detalle muestra la sección "Comprobante de entrega": descarga la foto con `GET /api/pedidos/:id/comprobante` (con el token) y la muestra en miniatura, con opción de ampliarla; si la API responde 404, avisa que no se adjuntó foto.
- Errores de cancelar y registrar pago: sin conexión, se avisa y la ventana sigue abierta; si la API responde 409 al registrar el pago (el pedido ya tenía pago), se cierra la ventana, se muestra "El pedido #id ya cuenta con cierre comercial." y se recarga el pedido; con otro 400 o 409 (p. ej. el pedido ya cambió de estado), se cierra, se muestra el mensaje y se recarga el pedido; con 403, se cierra y se avisa que no tiene permiso; si falló la foto del comprobante, la ventana sigue abierta con el aviso; con otro error, se avisa que no fue posible.
- Surtido no se cambia en la web: almacén lo marca en el sistema interno (los CU-08 y CU-09 son del sistema interno, no de la web). El pago se puede registrar en la web o en el sistema interno; ahí, al cobrar, el pedido pasa a Entregado con su método de pago y su fecha de entrega. La lista y el detalle se actualizan solos cada minuto, y al regresar a la pestaña, para reflejarlo (en el detalle, no mientras está abierta la ventana de cancelar o de pago). Ambos muestran el método de pago (Pendiente mientras no se cobra).
- El detalle muestra el historial del pedido: los eventos que regresa la API de su bitácora.
- Si la API responde 401, se cierra la sesión y se pasa a inicio de sesión con "Su sesión expiró. Inicie sesión nuevamente."

```mermaid
flowchart TD
    A[Menú lateral: Pedidos] --> B[GET /api/pedidos + clientes activos]
    B -- Error --> C[No fue posible cargar los pedidos · Reintentar] --> B
    B -- 401 --> S[Inicio de sesión: Su sesión expiró]
    B -- Éxito --> D[Lista con filtros y páginas]
    D -- Cambiar de página --> E[Sucursales de los clientes que falten] --> D
    D -- Clic en la fila o el folio --> F[GET /api/pedidos/:id]
    F -- 404 --> G["No existe un pedido con el folio #id"]
    F -- Éxito --> H[Detalle: avance, cliente y entrega, productos]
    D -- Nuevo pedido --> N["/pedidos/nuevo"]
    H -- "Editar pedido (Pendiente)" --> ED["/pedidos/:id/editar"]
    H -- "Registrar pago (Surtido, En reparto o Entregado sin pago para la asesora)" --> P["Modal: efectivo, tarjeta, referencia, comprobante y observaciones"]
    P -- Registrar pago --> P1[GET /api/pedidos/:id]
    P1 -- "Observaciones cambiadas" --> P4[PUT con el mismo Estatus y las observaciones]
    P1 -- "Sin cambios" --> P5
    P4 --> P5{"¿Hay foto?"}
    P5 -- Sí --> P6["POST /api/archivos (multipart, campo archivo)"]
    P6 -- Falla --> P7[Aviso; el pago no se registra] --> P
    P6 -- IdComprobante --> P8
    P5 -- No --> P8[POST /api/pagos-pedidos-app]
    P8 -- Éxito --> P2["Pago registrado. El pedido #id quedó Entregado."] --> H
    P1 -- "Ya no está en Surtido ni En reparto" --> P3[Mensaje y recarga del pedido] --> H
    P4 -- "400 o 409" --> P3
    P8 -- "409 (ya tenía pago)" --> P9["El pedido #id ya cuenta con cierre comercial."] --> P3
    P8 -- "400" --> P3
```

### 6. Editar pedido (módulo de ventas)

- `EditarPedidoVista.vue` usa las mismas secciones, resumen y modales que Nuevo pedido, y la misma lógica de formulario (`usarFormularioPedido.ts`); lo propio de la edición está en `usarEditarPedido.ts`. Solo se edita un pedido Pendiente (RF-PED-02).
- Al abrir, carga el pedido y llena el formulario: cliente fijo (no se puede cambiar), sucursal, modalidad, observaciones y productos con su cantidad. La sucursal se elige cuando llegan las sucursales activas del cliente.
- Se pueden cambiar productos y cantidades, modalidad, sucursal (a domicilio, su dirección es la de entrega) y observaciones, con las mismas validaciones y mensajes que Nuevo pedido.
- Las líneas que ya traía el pedido conservan su precio por kg; las nuevas toman el del inventario. El límite de una línea que ya venía es lo disponible o lo que ya tenía, lo que sea mayor; si su producto ya no está en el inventario, no se puede aumentar.
- Si el pedido ya no está Pendiente, en lugar del formulario se avisa "El pedido ya no puede modificarse porque se encuentra [estado]." con un enlace al detalle.
- Guardar confirma "¿Guardar los cambios del pedido #id por $total?", vuelve a consultar el pedido y, si sigue Pendiente, lo manda con `PUT /api/pedidos/:id` con la sucursal, los totales, las observaciones y las líneas nuevas; el cliente, la fecha, el estatus, el método de pago y la fecha de entrega van tal como llegaron.

```mermaid
flowchart TD
    A["Detalle: Editar pedido"] --> B[GET /api/pedidos/:id + inventario + clientes]
    B -- 404 --> C["No existe un pedido con el folio #id"]
    B -- "No está Pendiente" --> D["El pedido ya no puede modificarse porque se encuentra [estado]"]
    B -- Pendiente --> E[Formulario lleno + sucursales del cliente]
    E --> F[Guardar cambios]
    F --> G{"¿Datos válidos?"}
    G -- No --> H[Mostrar errores y enfocar el primero] --> E
    G -- Sí --> I["Modal: ¿Guardar los cambios del pedido #id por $total?"]
    I -- Corregir --> E
    I -- Guardar cambios --> J[GET + PUT /api/pedidos/:id]
    J -- "Ya no está Pendiente" --> K["El pedido cambió a [estado] mientras lo editaba"] --> E
    J -- Error --> L[No fue posible guardar los cambios] --> E
    J -- 401 --> M[Inicio de sesión: Su sesión expiró]
    J -- Éxito --> N["Detalle: Pedido actualizado correctamente."]
    E -- Salir con cambios --> O{"¿Descartar los cambios?"}
    O -- Seguir editando --> E
    O -- Descartar cambios --> P[Ruta elegida]
```

### 7. Reparto (módulo de reparto)

- `RepartoVista.vue` (CU-10, RF-REP-01 y RF-REP-02) es para el perfil `repartidor`, que solo ve esta pantalla (el enrutador lo regresa aquí si intenta otra). Por ahora también la ve el administrador (`TODO (perfiles)`). Funciona también en el navegador del teléfono. Se actualiza sola cada minuto.
- **Listos para reparto**: pedidos Surtidos a domicilio, del más antiguo al más reciente, con folio, cliente, sucursal, dirección con "Ver en Maps", teléfono, productos y observaciones; sin importes. Se eligen uno o varios e "Iniciar reparto" los pasa a En reparto (Estatus 3). Antes vuelve a consultar cada uno: si alguno ya no está Surtido, no pasa ninguno y avisa "El pedido #id ya fue tomado por otro repartidor." Quién lo tomó queda en la bitácora.
- **En reparto**: los que tomó el repartidor de la sesión (según la bitácora). "Registrar entrega" abre la misma ventana de cobro que "Registrar pago" (con comprobante opcional) y pregunta "¿Confirma que el pedido #id fue entregado?"; se registra con el mismo flujo (`POST /api/pagos-pedidos-app`) y el pedido queda Entregado. "No se entregó" pide el motivo (Cliente ausente, Dirección incorrecta, Cliente rechazó el pedido u Otro; con Otro, también las observaciones, máximo 250), y regresa el pedido a Surtido (Estatus 2) con el motivo en `MotivoEvento`; Reportes lo cuenta como entrega no realizada.
- Los pedidos se piden con `GET /api/pedidos?incluirEventos=true`, para saber por la bitácora quién tomó cada uno. Los motivos de los eventos se leen siempre de `Motivo`.
- Sin conexión: "El cambio no se guardó por falta de conexión. Intente nuevamente."

```mermaid
flowchart TD
    A[Reparto] --> B[GET /api/pedidos?incluirEventos=true]
    B -- Error --> C[No fue posible cargar los pedidos · Reintentar] --> B
    B -- Éxito --> D[Listos para reparto + En reparto]
    D -- Elegir y Iniciar reparto --> E[GET de cada uno]
    E -- "Alguno ya no está Surtido" --> F[El pedido #id ya fue tomado por otro repartidor] --> B
    E -- Todos Surtidos --> G[PUT con Estatus 3] --> B
    D -- Registrar entrega --> H[Cobro + ¿Confirma que el pedido #id fue entregado?] --> I["PUT de observaciones (si cambiaron), POST /api/archivos (si hay foto) y POST /api/pagos-pedidos-app"] --> B
    D -- No se entregó --> J[Motivo obligatorio] --> K[PUT con Estatus 2 y MotivoEvento] --> B
```

## Relación con los módulos

El flujo general del sistema está pensado para que cada módulo tenga una responsabilidad clara:

- Autenticación: acceso y gestión del token
- Principal: panel general
- Admin: usuarios y configuración
- Ventas: operación comercial
- Almacen: inventario y stock
- Reparto: entregas y logística

## Observación de desarrollo

El inicio de sesión y la consulta de inventario ya están conectados con la API. En ventas, Nuevo pedido ya usa el inventario, los clientes activos, sus sucursales y el registro de pedidos reales, y la pestaña Pedidos consulta la lista y el detalle, edita los pedidos pendientes, registra el pago y cancela. Las pantallas de administración y reparto todavía requieren integrar sus operaciones con el backend.
