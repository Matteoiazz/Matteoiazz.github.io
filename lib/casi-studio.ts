// -----------------------------------------------------------------------------
// CASI DI STUDIO — una pagina per i progetti principali (/progetti/<slug>/).
// Il codice viene dai repository: dove è accorciato c'è "// …" (o "# …"),
// a volte con qualche riga compattata per stare nel riquadro.
// -----------------------------------------------------------------------------

export type Codice = {
  /** Percorso del file nel repository, mostrato nella barra del riquadro. */
  file: string
  righe: string
}

export type Capitolo = {
  titolo: string
  testo: string[]
  codice?: Codice
}

/** Schema a livelli: ogni livello è una riga di blocchi. `mio` evidenzia la parte personale. */
export type Livello = {
  nome: string
  blocchi: { nome: string; nota?: string; mio?: boolean }[]
}

export type CasoStudio = {
  slug: string
  /** Paragrafo d'apertura, sotto il titolo. */
  sommario: string
  ruolo: string
  architettura: { didascalia: string; livelli: Livello[] }
  capitoli: Capitolo[]
  numeri: { v: string; k: string }[]
}

export const casiStudio: CasoStudio[] = [
  {
    slug: "tripify",
    sommario:
      "Una piattaforma di viaggi costruita in quattro, come sei microservizi indipendenti e un'app Android. La mia parte è il cuore del prodotto: il catalogo di voli, hotel e attività, con la disponibilità reale, e gli itinerari che gli utenti compongono, condividono o si fanno generare.",
    ruolo: "catalog-service e itinerary-service, dal database alle schermate Android",
    architettura: {
      didascalia:
        "Ogni servizio ha il suo database e nessuno condivide tabelle: si parlano via HTTP (Feign) o eventi (RabbitMQ). Itinerari non copia i dati del catalogo, li chiede ogni volta, così i due servizi non vanno mai fuori sincrono.",
      livelli: [
        { nome: "Client", blocchi: [{ nome: "App Android", nota: "Kotlin · Compose · MVVM", mio: true }] },
        {
          nome: "Ingresso",
          blocchi: [
            { nome: "API Gateway", nota: "rate limiting" },
            { nome: "Keycloak", nota: "OAuth2 · accesso Google" },
          ],
        },
        {
          nome: "Servizi",
          blocchi: [
            { nome: "catalog", nota: "annunci · ricerca · disponibilità", mio: true },
            { nome: "itinerary", nota: "liste · generazione · .ics", mio: true },
            { nome: "booking", nota: "carrello · checkout" },
            { nome: "user-auth", nota: "profili" },
            { nome: "communication", nota: "notifiche" },
          ],
        },
        {
          nome: "Dati",
          blocchi: [
            { nome: "PostgreSQL", nota: "uno per servizio" },
            { nome: "RabbitMQ", nota: "eventi" },
          ],
        },
      ],
    },
    capitoli: [
      {
        titolo: "Niente overbooking",
        testo: [
          "Quando un utente avvia il checkout, il catalogo blocca posti o camere per 15 minuti. Mentre si calcola la disponibilità la riga della classe tariffaria è bloccata in scrittura: due richieste per l'ultimo posto vengono servite una dopo l'altra, e la seconda trova il posto già occupato.",
          "La disponibilità non è un contatore: è il totale meno i blocchi ancora attivi, e per un hotel il minimo notte per notte. Alla fine il pagamento conferma il blocco; se il checkout fallisce, booking chiama la compensazione e il blocco si libera, come in una saga.",
        ],
        codice: {
          file: "catalog-service/…/AvailabilityServiceImpl.java",
          righe: `// FareClassRepository: la riga resta bloccata fino alla fine della transazione
@Lock(LockModeType.PESSIMISTIC_WRITE)
@Query("SELECT fc FROM FareClass fc WHERE fc.id = :id")
Optional<FareClass> findByIdForUpdate(@Param("id") Long id);

@Transactional
public HoldResultDTO holdSeats(Long fareClassId, int seats, String userId) {
    // … controlli su posti richiesti e volo già partito
    FareClass fareClass = fareClassRepository.findByIdForUpdate(fareClassId)
            .orElseThrow(() -> new CatalogItemNotFoundException(fareClassId));

    LocalDateTime now = LocalDateTime.now();
    int available = computeSeatAvailability(fareClass, now);
    if (available < seats) {
        throw new InsufficientAvailabilityException("Disponibilità insufficiente …");
    }

    SeatHold hold = SeatHold.builder()
            .fareClass(fareClass).seats(seats).userId(userId)
            .status(HoldStatus.HELD)
            .createdAt(now)
            .expiresAt(now.plus(HOLD_DURATION)) // 15 minuti
            .build();
    hold = seatHoldRepository.save(hold);
    return new HoldResultDTO(SEAT_PREFIX + hold.getId(), hold.getExpiresAt());
}`,
        },
      },
      {
        titolo: "Una ricerca, undici filtri",
        testo: [
          "Voli, hotel e attività sono sottoclassi della stessa entità JPA, quindi una sola ricerca li copre tutti. I filtri (categoria, parola chiave, prezzo, voto, destinazione, partenza, guida, servizi, voli diretti, data, posti) si combinano liberamente: la query si costruisce a runtime con il pattern Specification, aggiungendo un predicato per ogni filtro presente.",
          "La destinazione cambia significato a seconda del tipo: città d'arrivo per un volo, città per un hotel o un'attività. Con treat() la stessa condizione guarda il campo giusto per ogni sottoclasse.",
        ],
        codice: {
          file: "catalog-service/…/spec/CatalogItemSpecification.java",
          righe: `return (root, query, cb) -> {
    List<Predicate> predicates = new ArrayList<>();
    predicates.add(cb.isTrue(root.get("isActive")));

    if (keyword != null && !keyword.trim().isEmpty()) {
        String likePattern = "%" + keyword.toLowerCase() + "%";
        predicates.add(cb.or(
                cb.like(cb.lower(root.get("title")), likePattern),
                cb.like(cb.lower(root.get("description")), likePattern)));
    }

    // Destinazione: arrivalCity per i voli, city per hotel e attività
    if (destination != null && !destination.trim().isEmpty()) {
        String destPattern = "%" + destination.trim().toLowerCase() + "%";
        Root<Flight> flightRoot = cb.treat(root, Flight.class);
        Root<Hotel> hotelRoot = cb.treat(root, Hotel.class);
        predicates.add(cb.or(
                cb.and(cb.equal(root.type(), Flight.class),
                       cb.like(cb.lower(flightRoot.get("arrivalCity")), destPattern)),
                cb.and(cb.equal(root.type(), Hotel.class),
                       cb.like(cb.lower(hotelRoot.get("city")), destPattern))
                // …
        ));
    }
    // … prezzo, voto, servizi, voli diretti, data, posti
    return cb.and(predicates.toArray(new Predicate[0]));
};`,
        },
      },
      {
        titolo: "L'itinerario che si scrive da solo",
        testo: [
          "Da città, durata, numero di viaggiatori e budget, il servizio compone un itinerario completo: il volo più economico che abbia posti per tutta la comitiva (non il più economico in assoluto), un hotel nella stessa città esatta d'arrivo, un'attività al giorno finché il budget lo permette, e il volo di ritorno se c'è.",
          "Per l'hotel conta il costo totale, non il prezzo a listino: una camera da 80 € per due persone, per una comitiva di quattro, costa più di una da 100 € per quattro.",
        ],
        codice: {
          file: "itinerary-service/…/ItineraryService.java",
          righe: `// Il più economico tra i voli con posti per tutta la comitiva: uno con una sola
// tariffa da 6 posti non basta per 10 viaggiatori, anche se costa meno.
CatalogItemSummaryDTO flight = flights.stream()
        .filter(f -> flightHasCapacityFor(f, travelers))
        .findFirst()
        .orElse(null);

// Una camera da 80 € che ospita 2 persone richiede 2 camere (160 €) per una
// comitiva di 4, mentre una da 100 € che ne ospita 4 basta da sola.
private RoomChoice cheapestRoomChoiceFor(CatalogItemSummaryDTO hotel, int travelers) {
    if (hotel.roomTypes() == null || hotel.roomTypes().isEmpty()) return null;
    RoomChoice best = null;
    for (CatalogItemSummaryDTO.RoomTypeSummaryDTO roomType : hotel.roomTypes()) {
        int occupancy = (roomType.maxOccupancy() != null && roomType.maxOccupancy() > 0)
                ? roomType.maxOccupancy() : travelers;
        int rooms = (int) Math.ceil(travelers / (double) occupancy);
        BigDecimal totalPerNight = (roomType.price() != null ? roomType.price() : BigDecimal.ZERO)
                .multiply(BigDecimal.valueOf(rooms));
        if (best == null || totalPerNight.compareTo(best.totalPerNight()) < 0) {
            best = new RoomChoice(roomType, rooms, totalPerNight);
        }
    }
    return best;
}`,
        },
      },
      {
        titolo: "Due bug che ora riconosco",
        testo: [
          "Il primo: il lock ottimistico sulle liste condivise. Aggiungendo @Version a una tabella che aveva già delle righe, la colonna nasceva vuota; in SQL NULL = NULL non è mai vero, quindi ogni modifica a una lista esistente falliva con un falso conflitto. La correzione è un valore di default sulla colonna e una sistemazione una tantum delle righe vecchie.",
          "Il secondo: «Prenota tutto» aggiungeva davvero tutto al carrello, ma rispondeva con un errore 500. Un metodo della classe ne chiamava un altro annotato @Transactional, e una chiamata interna scavalca il proxy di Spring: la transazione non si apriva mai. Nei test non si vedeva perché ogni test gira già dentro una transazione. Ora la transazione si apre in modo esplicito.",
        ],
        codice: {
          file: "itinerary-service/…/ItineraryService.java · FavoriteList.java",
          righe: `// Prima: this.registerBookingAttempt(...) ignorava @Transactional
// (chiamata interna, il proxy di Spring non entra in gioco).
if (successCount > 0) {
    new TransactionTemplate(transactionManager)
            .executeWithoutResult(status -> repository.incrementBookingsCount(listId));
}

// Lock ottimistico: senza default le righe già esistenti restavano a NULL
@Version
@Column(name = "version", nullable = false, columnDefinition = "bigint default 0")
private Long version = 0L;`,
        },
      },
    ],
    numeri: [
      { v: "6", k: "microservizi" },
      { v: "2", k: "miei, dal database all'app" },
      { v: "11", k: "filtri combinabili" },
      { v: "15′", k: "di blocco al checkout" },
    ],
  },
  {
    slug: "tesi",
    sommario:
      "La mia tesi triennale: un'app desktop con cui il docente di Fondamenti di Programmazione prepara gli esami in Python per Moodle. Prima si scrivevano a mano, domanda per domanda, e un output atteso sbagliato arrivava agli studenti durante l'esame. Qui ogni test viene verificato eseguendo la soluzione, si esporta solo quando tutto passa, e un modello linguistico aiuta a scrivere e rivedere: ogni sua proposta passa dai test e niente cambia senza conferma. Con l'app il docente ha già preparato un esame vero, l'appello straordinario di novembre 2026.",
    ruolo: "Tutto: interfaccia, backend, funzioni AI, installer. Progetto individuale",
    architettura: {
      didascalia:
        "Electron avvia il backend Python su una porta libera e gli passa un codice segreto diverso a ogni avvio; tiene anche la chiave di OpenRouter, che la pagina non vede mai. La pagina non vede Node.js: parla solo col preload e, via HTTP, col backend. Il backend è esagonale: il dominio non dipende da niente, il modello linguistico è una porta come l'esecuzione del codice, i dettagli stanno negli adattatori.",
      livelli: [
        {
          nome: "Finestra",
          blocchi: [
            { nome: "Interfaccia React", nota: "TypeScript · Monaco · Tiptap", mio: true },
            { nome: "Preload", nota: "unico ponte · contextIsolation", mio: true },
          ],
        },
        {
          nome: "Electron",
          blocchi: [
            { nome: "Processo principale", nota: "porta libera · codice segreto · finestra", mio: true },
            { nome: "Chiave OpenRouter", nota: "portachiavi · master password", mio: true },
          ],
        },
        {
          nome: "Backend",
          blocchi: [
            { nome: "API FastAPI", nota: "X-App-Token · solo 127.0.0.1", mio: true },
            { nome: "Applicazione", nota: "verifica · AI · archivio", mio: true },
            { nome: "Dominio", nota: "esercizi · tracce", mio: true },
          ],
        },
        {
          nome: "Adattatori",
          blocchi: [
            { nome: "Esecuzione Python", nota: "3 s · 1 MB", mio: true },
            { nome: "Moodle XML", nota: "import · export", mio: true },
            { nome: "Archivio SQLite", nota: "backup · cestino", mio: true },
            { nome: "OpenRouter", nota: "porta LanguageModel", mio: true },
          ],
        },
      ],
    },
    capitoli: [
      {
        titolo: "Eseguire la soluzione come fa CodeRunner",
        testo: [
          "Gli output attesi non si scrivono: si ottengono eseguendo la soluzione del docente su ogni input. Per avere lo stesso risultato di Moodle l'app riproduce il tipo CodeRunner python3_w_input, che ristampa ogni riga letta con input(): per questo negli XML l'output atteso comincia con l'input.",
          "Ogni esecuzione ha un tempo limite di 3 secondi e un output massimo di 1 MB, controllato mentre il programma gira: una soluzione con un ciclo infinito viene fermata invece di bloccare l'app.",
        ],
        codice: {
          file: "backend/src/tesi/adapters/local_runner.py",
          righe: `# Riproduce il tipo CodeRunner "python3_w_input": ogni riga letta con input()
# viene ristampata sull'output.
_W_INPUT_PRELUDE = """\\
__saved_input__ = input
def input(prompt=""):
    s = __saved_input__(prompt)
    print(s)
    return s
"""

DEFAULT_TIMEOUT_S = 3.0
MAX_OUTPUT_BYTES = 1_000_000

def _wait(self, process, stdout_path, stderr_path):
    """Attende la fine del programma; lo interrompe se supera il tempo o l'output massimo."""
    deadline = time.monotonic() + self.timeout_s
    while process.poll() is None:
        output_size = stdout_path.stat().st_size + stderr_path.stat().st_size
        if output_size > self.max_output_bytes:
            _stop(process)
            return False, True
        if time.monotonic() > deadline:
            _stop(process)
            return True, False
        time.sleep(_POLL_INTERVAL_S)
    return False, False`,
        },
      },
      {
        titolo: "Un backend che solo l'app può usare",
        testo: [
          "Il backend esegue codice Python, quindi non deve rispondere a chiunque. Ascolta solo su 127.0.0.1, su una porta scelta all'avvio, e ogni richiesta alle API deve portare il codice segreto che Electron genera e passa sia al backend sia alla pagina. Una pagina web aperta nel browser non lo conosce e riceve un 401.",
          "Nell'app installata la pagina ha anche una Content Security Policy: un eventuale script dentro il testo di un esercizio importato non viene eseguito.",
        ],
        codice: {
          file: "backend/src/tesi/api/app.py · frontend/electron/main.cjs",
          righe: `@app.middleware("http")
async def require_token(request: Request, call_next):
    # Le richieste preliminari CORS (OPTIONS) non portano intestazioni personalizzate
    if request.url.path.startswith("/api") and request.method != "OPTIONS":
        sent = request.headers.get(TOKEN_HEADER, "")
        if not secrets.compare_digest(sent, token):
            return JSONResponse({"detail": "Richiesta non autorizzata"}, status_code=401)
    return await call_next(request)

// Electron: una porta libera a ogni avvio, poi il backend e l'attesa di /health
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}`,
        },
      },
      {
        titolo: "Dominio al centro, dettagli ai bordi",
        testo: [
          "Il backend segue l'architettura esagonale. Il dominio (esercizi e tracce) non importa niente di FastAPI, SQLite o subprocess; l'applicazione usa solo le porte, cioè le interfacce per eseguire codice e per l'archivio; gli adattatori sono le implementazioni concrete.",
          "Così i test del dominio non hanno bisogno di un database o di un processo Python, e cambiare il modo di eseguire il codice tocca un solo file. Lo stesso vale per l'AI: i casi d'uso conoscono solo la porta LanguageModel, e nei test al posto di OpenRouter c'è un modello finto.",
          "I test automatici sono 595: 212 con pytest sul backend, 383 con Vitest sull'interfaccia e sul processo principale di Electron. Prima di ogni installer GitHub Actions li esegue tutti su Windows, su Linux e su due Mac, uno per tipo di processore.",
        ],
        codice: {
          file: "backend/src/tesi/",
          righe: `tesi/
├── domain/          # esercizi e tracce: nessuna dipendenza esterna
│   ├── question.py
│   └── track.py
├── ports/           # interfacce di cui l'applicazione ha bisogno
│   ├── code_runner.py
│   ├── language_model.py
│   └── track_archive.py
├── application/     # casi d'uso
│   ├── verification.py
│   ├── student_code.py
│   ├── generate.py · review.py · fix.py · similar.py
│   └── archive.py
├── adapters/        # implementazioni concrete
│   ├── local_runner.py
│   ├── moodle_xml.py
│   ├── openrouter.py
│   └── sqlite_archive.py
└── api/             # FastAPI: rotte, codice segreto, CORS`,
        },
      },
      {
        titolo: "L'AI propone, i test decidono",
        testo: [
          "La seconda parte della tesi porta un modello linguistico dentro l'editor, con la chiave di OpenRouter del docente. Può generare la soluzione dal testo, rivederla cercando errori, casi limite, testo ambiguo e test mancanti, correggere una segnalazione mostrando le differenze e proporre esercizi simili nello stile del docente.",
          "Nessuna proposta arriva così com'è. La soluzione generata viene controllata come quella del docente: Python valido, la funzione attesa, lo stesso main, nessun errore sui test. Se un controllo fallisce, l'errore preciso torna al modello, fino a tre tentativi. Prima di ogni richiesta il docente vede cosa verrà inviato e può aggiungere indicazioni; alla fine decide lui se applicare.",
        ],
        codice: {
          file: "backend/src/tesi/application/generate.py",
          righe: `MAX_ATTEMPTS = 3

def generate_solution(
    question: Question, model: LanguageModel, runner: CodeRunner, notes: str = ""
) -> GeneratedSolution:
    messages = generate_request(question, notes)
    # …
    for attempt in range(1, MAX_ATTEMPTS + 1):
        reply = ask_json(model, messages)
        solution = solution_from(reply)
        explanation = _text(reply.get("spiegazione"))
        problems, runs = check_solution(solution, question, runner)
        if not problems:
            return GeneratedSolution(solution, explanation, attempt, runs, [])
        if attempt == MAX_ATTEMPTS:
            break
        messages = [
            *messages,
            Message("assistant", solution),
            Message(
                "user",
                RETRY_MESSAGE.format(problems="\\n".join(f"- {p}" for p in problems[:MAX_PROBLEMS])),
            ),
        ]
    # …`,
        },
      },
      {
        titolo: "Un esame vero",
        testo: [
          "Il docente ha usato l'app per preparare la traccia dell'appello straordinario di novembre 2026 di Fondamenti di Programmazione. A suo giudizio ha ridotto il tempo necessario a scriverla.",
          "Usandola ha chiesto tre cose, arrivate con la versione 1.4.0: cercare le tracce per data, far partire quelle nuove con i suoi test comuni, importare un solo file con molte tracce e ritrovarle separate nell'archivio. Per l'ultima bastavano i nomi delle domande, che contengono già il tipo di prova, la data e il numero della traccia: l'app li legge, raggruppa gli esercizi e chiede conferma prima di importarli.",
        ],
        codice: {
          file: "frontend/src/archiveImport.ts",
          righe: `/** Divide le domande per tipo, data e traccia ricavati dai nomi, nell'ordine in cui compaiono. */
export function trackGroups(questions: Question[]): TrackGroup[] {
  const groups = new Map<string, Question[]>();
  for (const question of questions) {
    const parts = parseName(question.name);
    const key = [parts.kind ?? "", parts.date, parts.track ?? DEFAULT_TRACK].join("|");
    groups.set(key, [...(groups.get(key) ?? []), question]);
  }
  return [...groups.values()].map((group) => {
    const { exam } = adoptImported(group, [], EMPTY_EXAM, []);
    const label = trackLabel({ kind: exam.kind, day: exam.date || null, number: exam.track });
    return { label, questions: group };
  });
}`,
        },
      },
    ],
    numeri: [
      { v: "595", k: "test automatici" },
      { v: "3", k: "sistemi operativi" },
      { v: "3", k: "tentativi al massimo per la soluzione dell'AI" },
      { v: "1.4.0", k: "versione consegnata con la tesi" },
    ],
  },
  {
    slug: "apkit4d",
    sommario:
      "Il progetto che apre la magistrale: in otto, con una ricercatrice del Dipartimento di Fisica come Product Owner, abbiamo costruito un'app che apre le acquisizioni 4D di un microscopio Zeiss, trova le alghe e ne ricostruisce le traiettorie in 3D. La versione 1.0 è uscita il 13 dicembre 2026. La mia parte è soprattutto la vista: la ricerca sulla libreria grafica, la base della finestra, la vista 3D che con lo zoom diventava lenta, i risultati che si riaprono senza rifare l'analisi.",
    ruolo: "Ricerca sulla GUI, base della finestra, vista 3D veloce, pannello di sinistra, riapertura dei risultati, comando di analisi",
    architettura: {
      didascalia:
        "Il nucleo (lettura dei .czi, preprocessing, rilevamento, tracce, statistiche) è una libreria che si usa anche da terminale; l'interfaccia PySide6 la usa senza che il nucleo sappia niente di Qt. La vista 3D è PyVista sopra VTK, dentro la finestra Qt. Preprocessing, rilevamento e tracce possono girare anche su una scheda video NVIDIA.",
      livelli: [
        {
          nome: "Interfaccia",
          blocchi: [
            { nome: "Finestra PySide6", nota: "menu · file_opened · run(path)", mio: true },
            { nome: "Pannello di sinistra", nota: "struttura · aspetto", mio: true },
            { nome: "Pipeline", nota: "cinque passi · barra del tempo" },
            { nome: "Coda", nota: "più acquisizioni in fila" },
          ],
        },
        {
          nome: "Vista 3D",
          blocchi: [{ nome: "Viewport PyVista", nota: "un disegno per cambio · mezza risoluzione in movimento", mio: true }],
        },
        {
          nome: "Terminale",
          blocchi: [
            { nome: "apkit4d pipeline", nota: "un solo comando di analisi", mio: true },
            { nome: "apkit4d gui", nota: "apre un .czi o i risultati" },
            { nome: "apkit4d benchmark", nota: "misure su dati sintetici" },
          ],
        },
        {
          nome: "Nucleo",
          blocchi: [
            { nome: "Preprocessing", nota: "rumore · sfondo" },
            { nome: "Rilevamento", nota: "blob" },
            { nome: "Tracce", nota: "collegamento nel tempo" },
            { nome: "Calcolo", nota: "processi paralleli · GPU" },
          ],
        },
        {
          nome: "Dati",
          blocchi: [
            { nome: "Lettura .czi", nota: "czifile · da 3 a 6 volte più veloce" },
            { nome: "Risultati salvati", nota: "si riaprono senza rifare l'analisi", mio: true },
          ],
        },
      ],
    },
    capitoli: [
      {
        titolo: "Prima, il prototipo",
        testo: [
          "Il gruppo è partito da un prototipo della ricercatrice. Farlo girare sui file di prova ha mostrato il primo problema: a ogni cambio di frame rifaceva da capo preprocessing e rilevamento.",
          "Abbiamo anche confrontato due librerie per leggere i .czi: czifile legge gli stessi dati, è da 3 a 6 volte più veloce e funziona con Python 3.14, e il gruppo è passato a quella.",
        ],
      },
      {
        titolo: "Due demo, stessi dati",
        testo: [
          "Per scegliere la libreria della vista 3D ho scritto due demo con le stesse funzioni (volume 3D, slider del tempo, contrasto, blob cliccabili, tracce, regione di interesse) e gli stessi dati, una con napari e una con PyVista, e le ho misurate.",
          "Sul volume reale sono quasi pari: cambio frame tra 87 e 100 millisecondi, rotazione tra 20 e 24 fotogrammi al secondo; PyVista parte prima e usa meno memoria. Una prima serie di misure era sbagliata, con il portatile a batteria e il trascinamento in napari che selezionava invece di ruotare: l'abbiamo rifatta e l'errore è scritto nel report. Io proponevo napari, che fa scrivere meno codice; il gruppo ha preferito PyVista, per avere più controllo sulla vista.",
        ],
      },
      {
        titolo: "La vista 3D veloce",
        testo: [
          "Con lo zoom la vista diventava lenta, soprattutto sulla scheda video integrata di un compagno. Le cause: ogni scatto della rotella disegnava la vista sei volte, da ferma si ridisegnava dieci volte al secondo, e ogni frame era a qualità piena anche in movimento.",
          "La correzione: un solo disegno per ogni cambiamento, nessun ridisegno da ferma, mezza risoluzione solo mentre la vista si muove. Lo scatto della rotella è passato da circa 300 a 34–45 millisecondi, il trascinamento da 165–182 a 57–76, il cambio frame da 206 a 106.",
          "La scoperta: la qualità ridotta di VTK trasformava le alghe in rombi mentre la vista si muoveva. La mezza risoluzione va altrettanto veloce e da ferma l'immagine è identica a prima, pixel per pixel.",
        ],
        codice: {
          file: "src/apkit4d/visualization/viewport.py",
          righe: `def _request_render(self) -> None:
    """
    This function asks Qt to repaint the view, and the repaint draws it once.
    more requests before the repaint are merged into one, so we can call it after every change.

    we don't use self.plotter.render(): it draws the view right away, and then the repaint that
    pyvistaqt asks for draws it a second time.
    """
    # the plotter has two update(): QWidget.update from Qt and BasePlotter.update from PyVista.
    # we want the Qt one, so we call it by name instead of relying on the order of the parent classes
    QWidget.update(self.plotter)

def _set_volume_quality(self, _obj: object, _event: str) -> None:
    """
    This function is called by VTK before every redraw: while the view moves the volume is drawn
    at a lower resolution, when it is still at full resolution.
    """
    render_window = self.plotter.render_window
    if render_window is None or self.plotter.iren is None:
        return
    actor = self.plotter.actors.get("volume")
    if actor is None:
        return

    moving = render_window.GetDesiredUpdateRate() > self.plotter.iren.interactor.GetStillUpdateRate()
    actor.mapper.SetImageSampleDistance(MOVING_IMAGE_SAMPLE_DISTANCE if moving else 1.0)`,
        },
      },
      {
        titolo: "Riaprire i risultati",
        testo: [
          "L'app esportava i risultati ma non sapeva rileggerli: per rivedere un'analisi bisognava rifarla. Ora si apre il file dei parametri e torna tutto com'era, l'acquisizione, la regione di interesse, le alghe e le traiettorie, senza ricalcolare niente.",
          "Il file può arrivare da un computer con un altro sistema operativo, oppure dal vecchio prototipo, che usava altri nomi. I parametri che non si riescono a leggere si saltano, e alghe e traiettorie si vedono comunque; se l'acquisizione non si trova, l'app chiede dov'è.",
          "Nello stesso sprint tre comandi da terminale quasi uguali sono diventati uno solo, pipeline, che fa l'analisi completa oppure, con --only, un passo alla volta.",
        ],
        codice: {
          file: "src/apkit4d/io/saved_results.py",
          righe: `@property
def recording_name(self) -> str:
    """File name of the recording, also when the json was written on another operating system."""
    # PureWindowsPath splits on both / and \\, while Path on Linux would not split a Windows path
    return PureWindowsPath(self.metadata["czi"]).name

def load_session(self, recording: Path | None = None) -> PrecomputedSession:
    # …
    tracks_path = self._table_path("tracks_table", "tracks")
    if tracks_path is not None:
        tracks = read_table(tracks_path)
        if "track_id" not in tracks and "particle" in tracks:  # tracks of the old ApKit4D
            tracks = tracks.rename(columns={"particle": "track_id"})
        tracking = TrackingResult(tracks=tracks, metadata={})
    # …

def _params[T](self, key: str, build: Callable[[dict[str, Any]], T]) -> T | None:
    """The parameters saved under \`\`key\`\`, None if they are missing or cannot be read."""
    saved = self.metadata.get(key)
    if not isinstance(saved, dict):
        return None
    try:
        return build(saved)
    except (TypeError, ValueError) as error:
        logger.warning("Ignoring the %s parameters of %s: %s", key, self.params_path.name, error)
        return None`,
        },
      },
      {
        titolo: "Meno lavoro, non più thread",
        testo: [
          "Nell'ultimo sprint la domanda era come rendere più fluida la riproduzione: con processi separati, o con la versione di Python senza GIL, il lucchetto che fa eseguire il codice a un thread alla volta. Ho scritto uno script che misura l'app vera e ho provato le strade una per una.",
          "Il limite era VTK, che tiene il GIL per tutto il tempo in cui disegna: in sottofondo leggere e preparare un frame richiede 1,8 millisecondi quando la finestra è ferma e 11 mentre disegna. Con gli istogrammi in un altro processo si scendeva da 48 a 35–38 fotogrammi al secondo, perché spedire il volume costa quanto il calcolo. E senza GIL l'app non parte ancora, perché PySide6 non lo supporta.",
          "Allora ho tolto lavoro: durante la riproduzione gli istogrammi si ricalcolano al massimo cinque volte al secondo, e l'ultimo volume si vede sempre. Sulla più piccola delle due acquisizioni di prova la velocità massima passa da 45 a 54 fotogrammi al secondo; sulla più grande resta 48, ma i 30 richiesti ora ci sono tutti, prima erano 27. Il ritardo dell'interfaccia scende da 15–18 a circa 1 millisecondo.",
        ],
        codice: {
          file: "src/apkit4d/gui/controllers/histogram_controller.py",
          righe: `class _RecomputeThrottle(QObject):
    """
    Lets the recompute for a new volume through at most once every \`interval_ms\`.

    The first new volume after a quiet moment is computed at once, so a single change (a step, the end of
    the playback) shows without delay. The new volumes that come too early are merged into one recompute,
    which runs when the interval is over, so the last volume is always shown. A recompute for the same
    volume (the user moves the intensity lines) runs at once, so the histogram follows the mouse.
    """
    # …
    def request(self, reset_range: bool) -> None:
        # …
        self._reset_range = self._reset_range or reset_range
        if self._timer.isActive():
            return
        wait_s = self._last_run + self._interval_s - time.monotonic()
        if not reset_range or wait_s <= 0:
            self._run()
        else:
            self._timer.start(math.ceil(wait_s * 1000))

    def _run(self) -> None:
        reset_range, self._reset_range = self._reset_range, False
        self._last_run = time.monotonic()
        if (recompute := self._recompute()) is not None:
            recompute(reset_range)`,
        },
      },
      {
        titolo: "Lavorare in otto",
        testo: [
          "Quattro sprint in Scrum, con la ricercatrice come Product Owner: backlog su Jira, pull request con review e CI su GitHub con test, linting e controllo dei tipi. Dieci pull request sono mie; la review della vista 3D ha avuto tredici commenti, risolti uno per uno, con test nuovi.",
          "La versione 1.0 ha 1376 test, gli installer per Windows e Linux e la documentazione online. Il codice è di tutti: i controlli dell'aspetto, partiti da me, oggi comprendono anche quelli aggiunti dai compagni per le alghe e le traiettorie.",
        ],
      },
    ],
    numeri: [
      { v: "300 → 45 ms", k: "scatto della rotella con lo zoom, al massimo" },
      { v: "45 → 54", k: "fotogrammi al secondo, sul file più piccolo" },
      { v: "1376", k: "test automatici del gruppo" },
      { v: "10", k: "pull request mie" },
    ],
  },
  {
    slug: "goldenstay",
    sommario:
      "Una web app di prenotazione per un resort sul mare di Tropea, fatta in coppia per il corso di Web Application e messa online. L'ospite sceglie le date, vede solo le camere libere con il totale già calcolato, prenota e scarica la ricevuta; l'amministratore crea camere e gestisce le prenotazioni.",
    ruolo: "Progetto in coppia, corso di Web Application",
    architettura: {
      didascalia:
        "Frontend Angular su Vercel, API Spring Boot in un container Docker su Render, database PostgreSQL gestito. Le variabili d'ambiente separano lo sviluppo dalla produzione: indirizzi del database e origini CORS non sono scritti nel codice.",
      livelli: [
        { nome: "Frontend", blocchi: [{ nome: "Angular", nota: "standalone · signals · guard · Vercel" }] },
        { nome: "Backend", blocchi: [{ nome: "Spring Boot", nota: "REST · JPA · Docker su Render" }] },
        { nome: "Dati", blocchi: [{ nome: "PostgreSQL", nota: "Render" }] },
      ],
    },
    capitoli: [
      {
        titolo: "Il prezzo come strategia",
        testo: [
          "Le tariffe cambiano con il periodo: agosto e i weekend costano il 20% in più, oltre le sette notti c'è uno sconto del 15%. Ogni tariffa è una classe che implementa la stessa interfaccia, e un solo punto decide quale applicare, in ordine di priorità.",
          "Aggiungere una tariffa vuol dire scrivere una classe nuova, senza toccare le altre né il codice che le usa. Lo stesso preventivo dà anche il prezzo a listino, per mostrare il risparmio o la maggiorazione.",
        ],
        codice: {
          file: "GoldenStay-Angular/src/app/core/…/booking-calculator.ts",
          righe: `export interface PricingStrategy {
  calculate(pricePerNight: number, nights: number): number;
  getName(): string;
}

/** Oltre le sette notti si applica uno sconto del 15% sull'intero soggiorno. */
export class LongStayDiscountStrategy implements PricingStrategy {
  calculate(pricePerNight: number, nights: number): number {
    const total = pricePerNight * nights;
    return nights > 7 ? total * 0.85 : total;
  }
  getName(): string {
    return 'Sconto Soggiorno Lungo (-15%)';
  }
}

/** Priorità: agosto, poi lo sconto lungo soggiorno, poi il weekend, infine il listino. */
getBestStrategy(checkIn: string, checkOut: string): PricingStrategy {
  const start = new Date(checkIn);
  const end = new Date(checkOut);
  if (start.getMonth() === 7 || end.getMonth() === 7) return new AugustPricingStrategy();
  if (countNights(checkIn, checkOut) > 7) return new LongStayDiscountStrategy();
  if (this.hasWeekend(start, end)) return new WeekendStrategy();
  return new StandardPricingStrategy();
}`,
        },
      },
      {
        titolo: "Camere da una factory",
        testo: [
          "Standard, Deluxe e Suite si creano con il pattern Factory. Ogni factory è un componente Spring con il nome del tipo, e Spring le raccoglie da solo in una mappa: il controller sceglie quella giusta dal tipo richiesto, senza una catena di if.",
        ],
        codice: {
          file: "GoldenStayBackEnd/…/controller/RoomController.java",
          righe: `@Component("SUITE")
public class SuiteRoomFactory implements RoomFactory {
    @Override
    public Room createRoom() {
        return new SuiteRoom();
    }
}

// Spring inietta tutte le factory, indicizzate per nome del componente
@Autowired
private Map<String, RoomFactory> factories;

public ResponseEntity<?> createRoomFactory(@PathVariable String type) {
    RoomFactory factory = factories.get(type.toUpperCase());
    if (factory == null) {
        return ResponseEntity.badRequest()
                .body(Map.of("error", "Tipo di camera non valido: " + type));
    }
    // …
}`,
        },
      },
      {
        titolo: "Libera o occupata",
        testo: [
          "Una camera è occupata se ha una prenotazione attiva che si sovrappone alle date richieste. Due intervalli si sovrappongono quando ognuno comincia prima che l'altro finisca; il giorno di partenza non conta, così chi parte e chi arriva lo stesso giorno non si escludono.",
        ],
        codice: {
          file: "GoldenStayBackEnd/…/repository/BookingRepository.java",
          righe: `/**
 * Vero se la camera ha già una prenotazione attiva che si sovrappone
 * all'intervallo richiesto. Il giorno di partenza non conta come occupato.
 */
@Query("""
        SELECT COUNT(b) > 0 FROM Booking b
        WHERE b.room.id = :roomId
          AND b.status <> 'CANCELLATA'
          AND b.checkIn < :checkOut
          AND b.checkOut > :checkIn
        """)
boolean isRoomBusy(@Param("roomId") Long roomId,
                   @Param("checkIn") LocalDate checkIn,
                   @Param("checkOut") LocalDate checkOut);`,
        },
      },
    ],
    numeri: [
      { v: "4", k: "tariffe" },
      { v: "3", k: "tipi di camera" },
      { v: "PDF", k: "ricevuta generata" },
      { v: "Online", k: "Vercel e Render" },
    ],
  },
]

export function casoStudio(slug: string) {
  return casiStudio.find((c) => c.slug === slug)
}
