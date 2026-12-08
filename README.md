# Sangre en la Torre del Reloj · Asistente del Moderador

App solo front-end (React + Vite + [StreamUI](https://streamui.org) / Tailwind v4) para moderar partidas con el script "**Trouble Brewing + Buchón - Mayordomo**". 
No se usan roles extra.

## Uso

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # genera dist/ (se puede abrir con npm run preview)
```

## Publicar en GitHub Pages

El workflow [.github/workflows/deploy.yml](.github/workflows/deploy.yml) compila y publica la app con cada push a `main`. No hace falta subir `dist/`.

**Qué se sube:** todo el proyecto menos `node_modules/`, `dist/` y los PDFs, que ya están excluidos en `.gitignore` (el repo es público y la app no los necesita).

**Primera vez:**
1. Crear un repo **público** en GitHub, por ejemplo `torre-del-reloj`, sin README.
2. En esta carpeta:
   ```bash
   git init
   git add .
   git status        # revisar que no aparezcan PDFs ni node_modules
   git commit -m "App moderador Torre del Reloj"
   git branch -M main
   git remote add origin https://github.com/USUARIO/torre-del-reloj.git
   git push -u origin main
   ```
3. En el repo: **Settings → Pages → Build and deployment → Source: "GitHub Actions"**.
4. En la pestaña **Actions**, esperar a que el workflow termine en verde. La app queda en `https://USUARIO.github.io/torre-del-reloj/`.

**Para actualizar:** `git add .`, `git commit -m "..."` y `git push`.

### Modo offline e instalación en el celular

La app es una PWA: después de abrirla una vez con conexión, carga sin internet. Se puede instalar como app:
- **Android (Chrome):** menú ⋮ → "Instalar app".
- **iPhone (Safari):** Compartir → "Agregar a inicio".

Cómo funciona: `public/sw.js` (service worker, solo activo en el build publicado), `public/manifest.webmanifest` y los íconos de `public/`. Las páginas se piden primero a la red, así que cada deploy nuevo se ve enseguida. Si no, alcanza con cerrar y reabrir la pestaña una vez.

**A tener en cuenta:**
- Cada dispositivo guarda su propia partida en su navegador: el celular y la compu no comparten estado.
- Cambiar de URL (otro repo o dominio) arranca con una partida vacía.

## Preparación

1. **Ronda:** cargás los nombres uno por uno o pegás una lista. Los asientos forman un círculo y se reordenan arrastrando, con mouse o con el dedo. Podés elegir si al soltar se intercambian o se inserta el jugador.
2. **Bolsa:** elegís los roles de la bolsa, o usás "Bolsa al azar". Se controla contra la tabla de `Reglas.pdf`, y el Barón suma 2 forasteros y resta 2 civiles. Si hay Borracho, elegís qué ficha de civil va a sacar.
3. **Asignar:** recorrés la ronda en orden y tocás la ficha que sacó cada jugador. Pasa sola al siguiente asiento.
4. **Preparar:** se elige el falso positivo de la Adivina, los 3 roles falsos para el Demonio y, si hay Buchón, los 3 roles para los Minions. Todo tiene un botón para sugerir al azar.

## Noche

- Muestra los pasos en orden. Solo aparecen los roles en juego, y los que no se despiertan se saltean solos: muertos, Sepulturero sin ejecución, Criador que no murió esa noche.
- Elegís a los jugadores tocándolos en la ronda.
- Calcula la información real de cada rol informativo: Chef, Empática, Adivina, Sepulturero, Criador, y sugiere qué mostrarle a Lavandera, Bibliotecario e Investigador.
- Si quien recibe la información está borracho o envenenado, avisa y sugiere información falsa. También recuerda cuándo el Recluso o el Espía pueden registrarse como otro rol.
- Para el ataque del Diablillo tiene en cuenta al Monje, al Soldado y al Alcalde (con la opción de redirigir el ataque). Si se elige a sí mismo, pide qué Minion pasa a ser el Diablillo.
- El botón "Mostrar al jugador" abre la pantalla completa en negro con letra gigante.
- Se avanza con ← y →.

## Día

La nominación y la votación se hacen en la mesa, sin la app. La app solo registra el resultado.

- **Ejecución:** botón "Ejecutar a un jugador", después tocás al jugador en la ronda (o en la lista) y confirmás. Muestra cuántos votos hacen falta (50% de los vivos o más; un empate no ejecuta a nadie). Se puede deshacer, y al deshacer también se revierte la conversión de la Mujer Escarlata si la ejecución la había provocado.
- **Votos de muertos:** lista de los muertos. Tocás a los que votaron para marcar que gastaron su único voto (tocar de nuevo se lo devuelve).
- **Virgen:** si la nominan por primera vez, elegís quién la nominó y la app resuelve: si es Civil, lo ejecuta al instante.
- **Cazador:** elegís a quién dispara y la app resuelve.
- Timer configurable en minutos, con alarma al terminar. Sigue corriendo aunque recargues la página.
- Alertas automáticas para Santo, Torpe, Alcalde, Mujer Escarlata y las condiciones de victoria.

## En cualquier momento

- Colores por equipo (bueno o malo) e íconos de envenenado, borracho, muerto y voto de muerto disponible.
- Ficha de cada jugador con notas.
- Pestañas de Grimorio (lista con cambios rápidos) e Historial.
- Modo oscuro y botón para ocultar los roles, para cuando los jugadores miran la pantalla.
- La partida se guarda en el navegador (`localStorage`) con cada cambio, así que un F5 no pierde nada. También se sincroniza entre pestañas.
- "Nueva partida" pregunta si mantener la misma ronda con roles nuevos o borrar todo.

## Decisiones de diseño

- Con 5 o 6 jugadores, la regla oficial omite que Minions y Demonio se conozcan. Los PDFs no dicen nada, así que el paso queda activo y aparece una nota para que el Moderador decida.
- La tabla llega a 15 jugadores. Si son más, los extras se cuentan como civiles y la app avisa.

## Dependencias

Se aplicó la regla de los 7 días: cada versión fijada se publicó hace al menos 7 días. Cuatro versiones nuevas eran demasiado recientes al momento de instalar (04/12/2026), así que se fijó la última versión anterior de cada una:

| Paquete | Pedido | Usado | Publicada | Motivo |
|---|---|---|---|---|
| vite | 8.4.1 (la última) | 8.4.0 | 26/11/2026 | 8.4.1 salió hace menos de 7 días |
| @vitejs/plugin-react | 6.3.1 (la última) | 6.3.0 | 09/11/2026 | 6.3.1 salió hace menos de 7 días |
| lucide-react | 1.87.0 (la última) | 1.81.0 | 26/11/2026 | 1.82 a 1.87 salieron hace menos de 7 días |
| playwright-core (solo para las pruebas, fuera del proyecto) | 1.65.2 (la última) | 1.65.1 | 13/11/2026 | 1.65.2 salió hace menos de 7 días |

El resto está en su última versión, publicada hace más de 7 días: React 19.3.1, Tailwind 4.3.5 y @streamuilib/react 0.6.0.

Las GitHub Actions del workflow también están fijadas a versiones exactas de 7 días o más: `actions/checkout@v7.0.1`, `actions/setup-node@v7.1.0` (en lugar de la v7.2.0, publicada el 02/12/2026), `actions/configure-pages@v6.0.0`, `actions/upload-pages-artifact@v5.0.0` y `actions/deploy-pages@v5.0.1`.
