# Cabina Studio

Mezclador de vídeo en vivo para escritorio: varias entradas, previa y programa, grabación y emisión, en español.

## Qué hace

- **Entradas:** cámaras y capturadoras, micrófonos, pantalla o ventana, listas de vídeo y música, imágenes, pase de fotos, señales de red (RTMP, SRT, RTSP, HLS), chat en pantalla, títulos, color y plugins web.
- **Pantallas divididas:** 13 disposiciones de hasta 9 recuadros, editables con el ratón (hasta 10). Un clic en un recuadro lo amplía a pantalla completa con la transición Fusión, y otro vuelve.
- **Sets virtuales:** cinco platós en 3D, o tus propias imágenes, con pantallas, mesa delante de la persona y planos de cámara que se acercan solos.
- **Efectos:** botón **FX** en cada entrada con imagen. Croma (fondo verde o azul), hacer transparente lo negro o lo blanco, brillo, contraste, saturación, tonos medios, temperatura, estilos, enfoque, desenfoque, pixelado, viñeta y recorte de bordes. Se copian de una entrada a otra.
- **PowerPoint y PDF:** diapositivas con botones, teclado o mando de presentaciones, y miniaturas para saltar a cualquiera.
- **Retardo de vídeo:** cualquier entrada, o el programa entero, con su sonido, de 1 a 120 segundos más tarde.
- **Titulador:** plantillas de tercios, pantallas completas, cintas, relojes, marcadores y avisos. Textos, cajas, imágenes, colores, animación, lista de nombres y CSV.
- **Comentarios:** lee a la vez los chats de YouTube, Twitch, Kick, TikTok y Facebook, y pone el que elijas en pantalla.
- **NDI:** recibe cámaras y programas NDI de la red, con sonido y luz de aviso, y envía el programa horizontal o vertical por NDI.
- **Cámaras PTZ:** mando para mover, acercar, enfocar y 9 posiciones. VISCA por TCP y UDP, Sony (VISCA sobre IP), Panasonic AW y cámaras USB con PTZ.
- **Videollamadas:** cada invitado entra con un enlace desde el navegador; ve el programa y oye todo menos su propia voz.
- **Mezcla:** previa y programa, corte, cuatro botones de transición configurables (mezclar, fusión, zoom, deslizar, cubo, cortinilla y más), palanca, fundido a negro y 4 capas.
- **PiP:** botón en cada entrada; posición, tamaño, forma, borde y sombra. Se arrastra sobre el programa.
- **Vertical 9:16:** se compone a la vez que el horizontal, con encuadre propio por entrada. Se puede grabar y emitir en uno, otro o ambos.
- **Lienzo vertical a tu gusto:** coloca el programa y cualquier entrada arrastrando, con plantillas, fondo, encuadre, esquinas redondeadas y formatos 9:16, 3:4, 4:5 y 1:1. El PiP tiene su propia posición en vertical.
- **Rendimiento:** usa la tarjeta gráfica para componer, reproducir y codificar cuando está disponible (**Ajustes → Rendimiento** lo muestra); los vídeos que no se usan sueltan su memoria.
- **Cámara virtual:** el programa aparece como una webcam en Zoom, Meet, TikTok Live Studio y otras, en horizontal o en vertical.
- **Clips:** guarda los últimos 15, 30 o 60 segundos sin haber grabado; recorta y exporta en horizontal, vertical o cuadrado.
- **Repetición:** deja en previa, a cámara lenta, lo que acaba de pasar.
- **Audio:** volumen, vúmetro, silencio, escucha individual, «audio sigue al vídeo» y limitador.
- **Publicidad y Auto TV:** lanza anuncios al acabar el tema, o cada N temas, y vuelve solo a la lista.
- **Multistream:** varios destinos RTMP, RTMPS o SRT a la vez; se arrancan juntos o por separado y cada uno se reconecta solo.

## Plugins de OBS y vMix

| | Compatible |
|---|---|
| Overlays web (fuentes «Navegador» de OBS, «Web Browser» de vMix), por dirección o archivo HTML | Sí |
| Mandos que usan obs-websocket 5 (Stream Deck, Companion, Touch Portal) | Funciones principales |
| Mandos que usan la API HTTP de vMix | Funciones principales |
| Plugins instalables de OBS (`.dll`, `.zip`; `.pkg` o `.plugin` en Mac) | Sí: **Plugins → Instalar y usar plugins de OBS**. Cabina descarga una vez el motor oficial de OBS Studio 32.1 (unos 190 MB), lo ejecuta en segundo plano separado de tu OBS, y sus fuentes y filtros llegan como una entrada con imagen y sonido. Un `.dll` es código de Windows y no funciona en Mac: allí hay que usar la versión del plugin para macOS. Deben ser compatibles con OBS 32 y de 64 bits; los paneles propios se manejan en «Abrir la ventana completa de OBS». La entrada no tiene transparencia. Windows puede preguntar por el cortafuegos: no hace falta permitir el acceso |
| NDI | Sí, entrada y salida |
| Títulos GT de vMix, API TCP de vMix | No |

El control externo viene desactivado y, al activarlo, solo acepta este equipo salvo que se permita la red local.

## Instalar en Windows

Descarga el `.exe` de la [última versión](https://github.com/AlanReyes9/Software-de-v-deo-/releases/latest). El instalador no está firmado, así que Windows mostrará un aviso de SmartScreen.

## Instalar en Mac Intel

Requiere macOS 13.5 (Ventura) o posterior. Descarga el `.dmg` de la [última versión](https://github.com/AlanReyes9/Software-de-v-deo-/releases/latest), ábrelo y arrastra el programa a Aplicaciones.

El programa no lleva firma de Apple. La primera vez macOS lo bloqueará: ve a **Ajustes del Sistema → Privacidad y seguridad** y pulsa **Abrir igualmente**, o ejecuta en Terminal `xattr -dr com.apple.quarantine "/Applications/Cabina Studio.app"`. Después permite cámara, micrófono y red local cuando lo pida. Para capturar la pantalla, actívalo en **Grabación de pantalla** y vuelve a abrirlo.

## Cámara virtual

Pulsa **Cámara virtual**, elige horizontal o vertical y enciéndela. En la otra aplicación elige la cámara **OBS Virtual Camera**. Lleva solo imagen: el sonido se elige aparte.

La primera vez hay que instalarla con el botón del mismo cuadro. Los sistemas exigen una cámara firmada y Cabina usa la oficial de [OBS Studio](https://obsproject.com) (GPL), que descarga de su página si no está. En Mac copia OBS a Aplicaciones, que debe seguir ahí, y hay que activar la extensión en **Ajustes del Sistema**. Mientras Cabina la usa, OBS no puede usarla a la vez.

Algunas aplicaciones solo aceptan cámaras 16:9 y recortan o estiran la vertical: para ellas está **Centrar la vertical en una imagen 16:9**.

## Comentarios del directo

En YouTube, Twitch, Kick y TikTok basta la dirección o el nombre del canal. Se leen los chats públicos, sin una API oficial salvo en Twitch y Facebook: si una plataforma cambia su página, esa lectura puede dejar de funcionar hasta que se actualice el programa.

- **TikTok** se lee con [tiktok-live-connector](https://github.com/zerodytrash/TikTok-Live-Connector), que usa el servicio externo Euler Stream; recibe el nombre de la cuenta.
- **Facebook** exige un token de acceso de la página. Se guarda cifrado en el equipo cuando el sistema lo permite.

## Presentaciones

Un PDF se abre directamente. Los archivos de PowerPoint (`.pptx`, `.ppt`, `.pps`), `.odp` y Keynote se convierten con el programa que haya en el equipo: PowerPoint, Keynote (gratuito en la App Store) o LibreOffice. En Mac hay que permitir que Cabina controle esa aplicación cuando el sistema lo pregunte. Son diapositivas fijas: no se conservan las animaciones ni los vídeos que lleven dentro. Si no hay ninguno de esos programas, exporta la presentación a PDF.

## Videollamadas y NDI

- Las llamadas son directas entre los dos equipos (WebRTC) y usan los servidores públicos de [VDO.Ninja](https://vdo.ninja) para encontrarse; necesitan internet y dependen de ese servicio. Quien tenga el enlace puede entrar. El enlace se guarda en el archivo de sesión.
- NDI® es una marca registrada de Vizrt NDI AB ([ndi.video](https://ndi.video)). El programa incluye su biblioteca, con licencia propia: revísala antes de vender o redistribuir.

## Desarrollo

Requiere Node 22. En Linux, además, el paquete `ffmpeg` del sistema.

```
npm install
npm start
npm test            # pruebas unitarias
npm run test:e2e    # la aplicación real (en Linux sin pantalla: xvfb-run -a npm run test:e2e)
npm run dist        # crea el instalador
```

| Carpeta | Contenido |
|---|---|
| `src/main` | Ventanas, FFmpeg, clips, plugins web, control externo, NDI (en un proceso aparte) y PTZ |
| `src/renderer` | Interfaz, motor de mezcla, audio |
| `tools` | `platos.py` genera con Blender las imágenes de los sets virtuales |

FFmpeg se distribuye bajo GPL mediante `ffmpeg-static`; tenlo en cuenta si vas a vender o redistribuir el programa. El módulo de VDO.Ninja (`src/renderer/vendor`) usa licencia MPL 2.0. `tiktok-live-connector` queda fijado en la 2.4.0, con licencia MIT: las versiones posteriores usan AGPL. `pdfjs-dist`, de Mozilla, usa licencia Apache 2.0. La tipografía Barlow usa licencia OFL.
