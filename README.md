# Cabina Studio

Mezclador de vídeo en vivo para escritorio: varias entradas, previa y programa, grabación y emisión, en español.

## Qué hace

- **Entradas:** cámaras y capturadoras, micrófonos, pantalla o ventana, listas de vídeo y música, imágenes, rótulos (tercio inferior, versículo, cinta, reloj, cuenta atrás), color y plugins web.
- **Mezcla:** previa y programa, corte, fundido, mezclar, barrido, cubo, palanca, fundido a negro y 4 capas.
- **PiP:** botón en cada entrada; posición, tamaño, forma, borde y sombra. Se arrastra sobre el programa.
- **Vertical 9:16:** se compone a la vez que el horizontal, con encuadre propio por entrada. Se puede grabar y emitir en uno, otro o ambos.
- **Clips:** guarda los últimos 15, 30 o 60 segundos sin haber grabado; recorta y exporta en horizontal, vertical o cuadrado.
- **Audio:** volumen, vúmetro, silencio, escucha individual, «audio sigue al vídeo» y limitador.
- **Publicidad y Auto TV:** lanza anuncios al acabar el tema, o cada N temas, y vuelve solo a la lista.
- **Emisión:** varios destinos RTMP/RTMPS a la vez, con reconexión independiente.

## Plugins de OBS y vMix

| | Compatible |
|---|---|
| Overlays web (fuentes «Navegador» de OBS, «Web Browser» de vMix), por dirección o archivo HTML | Sí |
| Mandos que usan obs-websocket 5 (Stream Deck, Companion, Touch Portal) | Funciones principales |
| Mandos que usan la API HTTP de vMix | Funciones principales |
| Plugins instalables de OBS (`.dll`) | No: solo se ejecutan dentro de OBS. Usa la Cámara virtual de OBS como entrada |
| Títulos GT de vMix, NDI, API TCP de vMix | No |

El control externo viene desactivado y, al activarlo, solo acepta este equipo salvo que se permita la red local.

## Instalar en Windows

En GitHub: **Actions → Instalador → última ejecución → Artifacts → Cabina-Studio-Windows**. El instalador no está firmado, así que Windows mostrará un aviso de SmartScreen.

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
| `src/main` | Ventanas, FFmpeg, clips, plugins web, control externo |
| `src/renderer` | Interfaz, motor de mezcla, audio |

FFmpeg se distribuye bajo GPL mediante `ffmpeg-static`; tenlo en cuenta si vas a vender o redistribuir el programa. La tipografía Barlow usa licencia OFL.
