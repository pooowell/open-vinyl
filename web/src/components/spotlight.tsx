import Image from "next/image";
import { ExternalIcon } from "./external-icon";
import { Reveal } from "./reveal";

const VD = "https://vd.openvinyl.dev";

/** Spotlight: Vinyl Destination, an app built on the Open Vinyl API like any other client. */
export function Spotlight() {
  return (
    <Reveal className="panel grid justify-items-center gap-6 p-8 text-center sm:p-12">
      <h3>
        <Image src="/vinyl-destination-logo.png" alt="Vinyl Destination" width={1460} height={844}
               className="h-24 w-auto sm:h-28" />
      </h3>
      <p className="max-w-md text-lg text-muted">Scan your records, keep your collection, and compare it with friends.</p>
      <a href={VD} target="_blank" rel="noopener" className="btn-primary">
        Open Vinyl Destination <ExternalIcon className="h-3.5 w-3.5" />
      </a>
    </Reveal>
  );
}
