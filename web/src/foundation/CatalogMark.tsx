type Shape = "environment" | "vm" | "container" | "storage";

// Tiny, reusable silhouettes for long catalogs. These are not 3D previews:
// all rows share this one set of symbols and need no workbench renderer.
export function CatalogSymbols() {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute" }}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="nl-aluminum" x2=".8" y2=".8">
          <stop stopColor="#f5fbff" />
          <stop offset="1" stopColor="#abc4e4" />
        </linearGradient>
        <linearGradient id="nl-enamel" x2=".2" y2="1">
          <stop stopColor="#84baff" />
          <stop offset="1" stopColor="#3772c9" />
        </linearGradient>
        <linearGradient id="nl-drive" x2=".95" y2="0">
          <stop stopColor="#506e96" />
          <stop offset=".35" stopColor="#96b6de" />
          <stop offset="1" stopColor="#234f8d" />
        </linearGradient>
        <g id="nl-layer" strokeLinejoin="round" strokeWidth="1.15">
          <path
            d="M4 13 24 3l20 10v4L24 27 4 17Z"
            fill="#6589b0"
            stroke="#365882"
          />
          <path d="M24 23 44 13v4L24 27Z" fill="#3d5d88" />
          <path
            d="M4 13 24 3l20 10-20 10Z"
            stroke="#819cbc"
            fill="url(#nl-aluminum)"
          />
        </g>
        <symbol id="nl-environment" viewBox="0 0 48 48">
          <use href="#nl-layer" y="17" />
          <use href="#nl-layer" y="9" />
          <use href="#nl-layer" y="1" />
          <path
            d="M4 14 24 4l20 10-20 10Z"
            fill="url(#nl-enamel)"
            stroke="#2360ad"
            strokeLinejoin="round"
            strokeWidth="1.15"
          />
          <path
            d="M15 13 24 17 33 13M24 17v-6"
            fill="none"
            stroke="#e4f2ff"
            strokeWidth="1.4"
          />
          <g fill="#fff">
            {[
              [15, 13],
              [24, 17],
              [33, 13],
              [24, 10],
            ].map(([cx, cy]) => (
              <circle key={cx + "-" + cy} cx={cx} cy={cy} r="1.85" />
            ))}
          </g>
        </symbol>
        <symbol id="nl-vm" viewBox="0 0 48 48">
          <g strokeLinejoin="round" strokeWidth="1">
            <path
              d="M4 12 22 4l22 10v21l-18 9L4 33Z"
              fill="#304865"
              stroke="#223f65"
            />
            <path
              d="M4 12 22 4l22 10-18 9Z"
              fill="url(#nl-aluminum)"
              stroke="#6681a2"
            />
            <path d="M26 23 44 14v21l-18 9Z" fill="#49668c" />
            <path
              d="m7 13 18 9m-18-2 18 9m-18-2 18 9m1-6 18-9m-18 16 18-9"
              stroke="#adc2dd"
              fill="none"
            />
            <path
              d="m8 17 10 5M8 24l10 5M8 31l10 5"
              stroke="#12233d"
              strokeWidth="3"
            />
            <path
              d="M21 23.5 24 25M21 30.5 24 32M21 37.5 24 39"
              stroke="#8de1ff"
              strokeWidth="1.6"
            />
            <path d="m17 9 11 5m-14-3 11 5" fill="none" stroke="#7193bd" />
          </g>
        </symbol>
        <symbol id="nl-container" viewBox="0 0 48 48">
          <g strokeLinejoin="round" strokeWidth="1">
            <path
              d="M3 12 19 5l26 11v21l-16 7L3 33Z"
              fill="url(#nl-enamel)"
              stroke="#244d88"
            />
            <path
              d="M3 12 19 5l26 11-16 7Z"
              fill="url(#nl-aluminum)"
              stroke="#547fb3"
            />
            <path d="M29 23 45 16v21l-16 7Z" fill="#245499" stroke="#224880" />
            <path
              d="M7 17v14m4-12v14m4-12v14m4-12v14m4-12v14m3-13v14"
              stroke="#2357a6"
              strokeWidth="1.7"
            />
            <path
              d="M33 24v16m8-20v16m-4-14v16"
              stroke="#d3eaff"
              strokeWidth="1.2"
            />
            <path d="m31 32 4-2m4-2 4-2" stroke="#f7fbff" strokeWidth="1.2" />
          </g>
        </symbol>
        <symbol id="nl-storage" viewBox="0 0 48 48">
          {[23, 13, 3].map((y) => (
            <g key={y} transform={"translate(0 " + y + ")"}>
              <path
                d="M6 9v5a18 7.5 0 0 0 36 0V9Z"
                fill="url(#nl-drive)"
                stroke="#31517b"
              />
              <ellipse
                cx="24"
                cy="9"
                rx="18"
                ry="7.5"
                fill="url(#nl-aluminum)"
                stroke="#6181aa"
              />
              <path d="m33 17 4-1.6" stroke="#bef1ff" strokeWidth="1.7" />
            </g>
          ))}
          <ellipse cx="24" cy="12" rx="5" ry="2.1" fill="#6a8db9" />
        </symbol>
      </defs>
    </svg>
  );
}

export function CatalogMark({
  kind,
  size = 38,
}: {
  kind: Shape;
  size?: number;
}) {
  return (
    <svg
      className="catalog-mark"
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 48 48"
    >
      <use href={"#nl-" + kind} />
    </svg>
  );
}

// Purely decorative. Nothing on the sign-in page is inferred from a user's
// environment or fetched before authentication.
export function EntryIllustration() {
  return (
    <svg
      className="entry-illustration"
      aria-hidden="true"
      viewBox="0 0 1230 450"
    >
      <g
        fill="none"
        stroke="var(--strong-line)"
        strokeWidth="1.5"
        strokeLinejoin="round"
      >
        <path d="M-25 231 196 122 480 260M-25 240 216 358 483 227M1160 340l-188-92 268-129M809 265l235-114 223 108" />
        <path
          d="M46 115 276 226 75 324M1050 387 816 272M1216 270l-226-110 108-52"
          strokeDasharray="6 6"
        />
        <path
          d="M-15 268 165 179l176 86 170-83M727 141l330 163 118-58"
          stroke="var(--accent)"
          strokeOpacity=".48"
        />
        <g
          className="entry-trace"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeDasharray=".14 .86"
          opacity="0"
        >
          <path pathLength="1" d="M165 179 341 265 511 182" />
          <path pathLength="1" d="M1175 246 1057 304 727 141" />
        </g>
      </g>
      <g fill="#255188" opacity=".12">
        <path d="m119 168 43-21 52 26-43 22Z" />
        <path d="m188 356 32-15 36 18-31 16Z" />
        <path d="m1010 151 30-15 38 19-31 15Z" />
        <ellipse cx="1164" cy="345" rx="31" ry="14" />
      </g>
      <g fill="var(--surface)" stroke="var(--accent)" strokeWidth="1.65">
        <circle cx="341" cy="265" r="4.5" />
        <circle cx="1057" cy="304" r="4.5" />
        <circle cx="196" cy="122" r="4" />
        <circle cx="972" cy="248" r="4" />
      </g>
      <use href="#nl-vm" x="107" y="82" width="116" height="116" />
      <use href="#nl-environment" x="177" y="296" width="80" height="80" />
      <use href="#nl-container" x="1005" y="89" width="78" height="78" />
      <use href="#nl-storage" x="1121" y="278" width="79" height="79" />
    </svg>
  );
}
