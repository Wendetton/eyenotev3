// Idade por extenso a partir da data de nascimento do ProDoctor (DD/MM/AAAA). '' se não der para saber.
export function idadePorExtenso(nascimento, agora = new Date()) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(nascimento || '').trim());
  if (!m) return '';
  const [dia, mes, ano] = m.slice(1).map(Number);
  const [a, me, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora).split('-').map(Number);
  const meses = (a - ano) * 12 + me - mes - (d < dia ? 1 : 0);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || meses < 0 || meses > 130 * 12) return '';
  if (meses < 24) return `${meses} ${meses === 1 ? 'mês' : 'meses'}`;
  return `${Math.floor(meses / 12)} anos`;
}
