"use client";
import { useState, type RefObject } from "react";
import {
  ArrowRight,
  Clock3,
  LoaderCircle,
  ScanBarcode,
  Search,
} from "lucide-react";
import { clearSearchHistory, readSearchHistory } from "@/lib/search-history";

export default function CatalogSearch({
  value,
  onChange,
  onSearch,
  onScan,
  busy,
  inputRef,
  username,
}: {
  value: string;
  onChange: (value: string) => void;
  onSearch: (value: string) => void;
  onScan: () => void;
  busy: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  username: string;
}) {
  const [history, setHistory] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = history.filter((query) =>
    query.toLowerCase().includes(value.trim().toLowerCase()),
  );
  const visible = open && matches.length > 0;
  function submit(query: string) {
    if (!query.trim()) return;
    onSearch(query);
    setOpen(false);
    setActive(-1);
    inputRef.current?.blur();
  }
  return (
    <div
      className="catalog-search-wrap"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <form
        className="catalog-search"
        onSubmit={(event) => {
          event.preventDefault();
          submit(value);
        }}
      >
        <Search size={20} />
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => {
            setHistory(readSearchHistory(username));
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              setActive(-1);
            }
            if (!visible) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current) =>
                event.key === "ArrowDown"
                  ? (current + 1) % matches.length
                  : current <= 0
                    ? matches.length - 1
                    : current - 1,
              );
            }
            if (event.key === "Enter" && active >= 0 && matches[active]) {
              event.preventDefault();
              submit(matches[active]);
            }
          }}
          placeholder="Artist, album, or barcode"
          aria-label="Search catalog"
          role="combobox"
          aria-autocomplete="list"
          aria-controls={visible ? "recent-searches" : undefined}
          aria-expanded={visible}
          aria-activedescendant={
            visible && active >= 0 ? `recent-search-${active}` : undefined
          }
          autoComplete="off"
          enterKeyHint="search"
          maxLength={200}
        />
        <button
          type="button"
          className="catalog-scan"
          onClick={onScan}
          aria-label="Scan a barcode"
        >
          <ScanBarcode size={21} />
        </button>
        <button
          className="button primary"
          aria-label="Search catalog"
          disabled={!value.trim() || busy}
        >
          {busy ? (
            <LoaderCircle className="spin" size={15} />
          ) : (
            <ArrowRight size={15} />
          )}
          <span>Search</span>
        </button>
      </form>
      {visible && (
        <div className="search-history">
          <div className="search-history-heading">
            <span>Recent searches</span>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                clearSearchHistory(username);
                setHistory([]);
                setOpen(false);
              }}
            >
              Clear history
            </button>
          </div>
          <div role="listbox" id="recent-searches" aria-label="Recent searches">
            {matches.map((query, index) => (
              <button
                key={query}
                id={`recent-search-${index}`}
                type="button"
                role="option"
                aria-selected={active === index}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => submit(query)}
              >
                <Clock3 size={15} aria-hidden="true" />
                <span>{query}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
