// Aviso de escrita no vault: o serviço (servico.mjs) se registra para agendar a sincronia git depois de cada gravação.
let ouvinte = null;
export const aoEscrever = (fn) => { ouvinte = fn; };
export const escreveu = (arquivo) => { try { ouvinte?.(arquivo); } catch {} };
