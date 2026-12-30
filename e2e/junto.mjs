// Os módulos na mesma sessão. Cada um tem as suas provas; aqui é o que só pode falhar por estarem juntos: a memória que o Windows
// empresta à Foto, ao Vetor e à Página chega ao ecrã pelo mesmo aviso, e as folhas de estilos dos três ficam carregadas ao mesmo tempo.
import path from "node:path";

export async function testarJunto(browser, erros, { capturas, passar, falhar }) {
  const nome = "juntos: Foto, Vetor, Página, Foto, Vetor e Página outra vez, sem recarregar";
  const js = (f, ...a) => browser.execute(f, ...a);
  const esperar = (f, msg, ms = 20_000) => browser.waitUntil(f, { timeout: ms, interval: 150, timeoutMsg: msg });
  const ha = (s) => js((x) => Boolean(document.querySelector(x)), s);
  const cores = (s) => js((x) => {
    const c = document.querySelector(x);
    if (!c?.width || !c.height) return 0;
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    return new Set(Array.from({ length: 900 }, (_, i) => { const p = Math.floor((i * d.length) / 3600) * 4; return `${d[p]},${d[p + 1]},${d[p + 2]},${d[p + 3]}`; })).size;
  }, s);
  /** O que a folha de estilos do vizinho podia mudar. */
  const estilos = () => js(() => [".foto-topo", ".foto-opcoes", ".foto-opcoes select", ".foto-lado"].map((s) => {
    const e = document.querySelector(s);
    if (!e) return `${s}: não está`;
    const c = getComputedStyle(e);
    return `${s}: ${[c.padding, c.maxHeight, c.overflowY, c.fontSize, c.minHeight, c.maxWidth].join(" ")}`;
  }).join("\n"));
  const foto = async (vez) => {
    await js(() => window.__hnTeste.ir("foto"));
    await esperar(() => ha(".foto-recentes button"), `${vez}: o trabalho da Foto não está na lista`);
    await js(() => document.querySelector(".foto-recentes button").click());
    await esperar(() => ha("canvas.foto-imagem"), `${vez}: a Foto não abriu`);
    await esperar(async () => (await cores("canvas.foto-imagem")) > 20, `${vez}: a Foto não se desenhou`);
    const via = await js(() => window.__hnFoto().via);
    if (process.platform === "win32" && via !== "memória partilhada") throw new Error(`${vez}: a Foto ficou sem a memória partilhada (${via})`);
    return estilos();
  };
  const vetor = async (vez) => {
    await js(() => window.__hnTeste.ir("vetor"));
    await esperar(() => ha("[data-medida=logotipo]:not(:disabled)"), `${vez}: a página do Vetor não abriu`);
    await js(() => document.querySelector("[data-medida=logotipo]").click());
    await esperar(() => js(() => window.__hnTeste.vetor?.()?.fase === "aberto"), `${vez}: a folha do Vetor não abriu`);
    await esperar(async () => (await cores(".vetor-tela canvas")) > 1, `${vez}: o Vetor não se desenhou`);
    const sem = await js(() => window.__hnTeste.vetorSemMemoria ?? null);
    if (process.platform === "win32" && sem) throw new Error(`${vez}: o Vetor ficou sem a memória partilhada (${sem})`);
  };
  const pagina = async (vez) => {
    await js(() => window.__hnTeste.ir("pagina"));
    await esperar(() => ha("[data-medida=folheto]:not(:disabled)"), `${vez}: a entrada da Página não abriu`);
    await js(() => document.querySelector("[data-medida=folheto]").click());
    await esperar(() => js(() => window.__hnTeste.ecra().includes("paginaEditar") && Boolean(window.__hnTeste.pagina?.()?.estado)), `${vez}: o documento da Página não abriu`);
    await esperar(async () => (await cores(".vetor-tela canvas")) > 1, `${vez}: a Página não se desenhou`);
    const sem = await js(() => window.__hnTeste.paginaSemMemoria ?? null);
    if (process.platform === "win32" && sem) throw new Error(`${vez}: a Página ficou sem a memória partilhada (${sem})`);
  };
  try {
    await js(() => window.__hnTeste.tema("claro"));
    const antes = await foto("1.ª vez");
    await vetor("1.ª vez");
    await browser.saveScreenshot(path.join(capturas, "claro-81-vetor-depois-da-foto.png"));
    const doVetor = await estilos();
    await pagina("1.ª vez");
    await browser.saveScreenshot(path.join(capturas, "claro-83-pagina-depois-do-vetor.png"));
    const depois = await foto("2.ª vez");
    await browser.saveScreenshot(path.join(capturas, "claro-82-foto-depois-do-vetor.png"));
    if (antes !== depois) throw new Error(`a Foto mudou de aspecto depois de se abrirem o Vetor e a Página:\n${antes}\n→\n${depois}`);
    await vetor("2.ª vez");
    const outraVez = await estilos();
    if (doVetor !== outraVez) throw new Error(`o Vetor mudou de aspecto depois de se abrir a Página:\n${doVetor}\n→\n${outraVez}`);
    await pagina("2.ª vez");
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
  } catch (err) {
    falhar(nome, err.message);
    await browser.saveScreenshot(path.join(capturas, "FALHOU-juntos.png")).catch(() => undefined);
  } finally {
    await js(() => window.__hnTeste.ir("hoje", null)).catch(() => undefined);
  }
}
