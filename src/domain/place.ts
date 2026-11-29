const DIRECTIONS: Record<string, string> = {
  N: "norte", NNE: "nornoreste", NE: "noreste", ENE: "estenoreste",
  E: "este", ESE: "estesureste", SE: "sureste", SSE: "sursureste",
  S: "sur", SSW: "sursuroeste", SW: "suroeste", WSW: "oeste-suroeste",
  W: "oeste", WNW: "oestenoroeste", NW: "noroeste", NNW: "nornoroeste",
};
const COUNTRIES: Record<string, string> = {
  Panama: "Panamá", Peru: "Perú", Mexico: "México", Ecuador: "Ecuador",
  Chile: "Chile", Bolivia: "Bolivia", Colombia: "Colombia", Argentina: "Argentina",
  Brazil: "Brasil", Venezuela: "Venezuela", Guatemala: "Guatemala", Nicaragua: "Nicaragua",
};

export function formatPlace(place: string | null | undefined): string {
  if (!place) return "Ubicación sin descripción";
  const match = /^(\d+(?:\.\d+)?) km ([NSEW]{1,3}) of (.+)$/.exec(place);
  if (!match || !DIRECTIONS[match[2]]) return place;
  const location = match[3].replace(/, ([^,]+)$/, (original, country: string) =>
    COUNTRIES[country] ? `, ${COUNTRIES[country]}` : original,
  );
  return `A ${match[1]} km al ${DIRECTIONS[match[2]]} de ${location}`;
}
