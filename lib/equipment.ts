export type EquipmentKind = "turntable" | "speakers";
export type EquipmentModel = {
  kind: EquipmentKind;
  model: string;
  url: string;
};
// A small, source-linked catalog. Custom entries remain available for every model.
// Product photography is not copied; collectors can upload their own setup photos.
export const equipmentModels: EquipmentModel[] = [
  {
    kind: "turntable",
    model: "Audio-Technica AT-LP120XUSB",
    url: "https://www.audio-technica.com/en-us/at-lp120xusb",
  },
  {
    kind: "turntable",
    model: "Audio-Technica AT-LP60XBT",
    url: "https://www.audio-technica.com/en-us/at-lp60xbt",
  },
  ...["RT82", "RT83", "RT84", "RT85"].map((model) => ({
    kind: "turntable" as const,
    model: `Fluance ${model}`,
    url: "https://www.fluance.com/blog/setup-fluance-reference-turntable/",
  })),
  {
    kind: "turntable",
    model: "Pro-Ject Debut Carbon EVO",
    url: "https://www.project-audio.com/en/product/debut-carbon-evo/",
  },
  {
    kind: "turntable",
    model: "Technics SL-1200MK2",
    url: "https://eu.technics.com/dj/spotlight-on-iconic-products/",
  },
  ...["YU4", "YU6"].map((model) => ({
    kind: "speakers" as const,
    model: `Kanto ${model}`,
    url: `https://kantoaudio.com/powered-speakers/${model.toLowerCase()}/`,
  })),
  ...["R1280T", "R1280DB"].map((model) => ({
    kind: "speakers" as const,
    model: `Edifier ${model}`,
    url: "https://us.edifier.com/collections/speaker",
  })),
];
export function searchEquipment(kind: EquipmentKind, query: string) {
  const terms = query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/);
  return equipmentModels
    .filter(
      (m) =>
        m.kind === kind &&
        terms.every((t) =>
          m.model
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .includes(t),
        ),
    )
    .slice(0, 8);
}
