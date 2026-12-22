//! What `build` refuses before any content is read.

use nightfire::{
    block, children, choice, document, field, flag, inline, integer, optional, parts, plain,
    reference, required, set, to_block, to_part, variants, BlockType, Catalogue, CatalogueError,
    Code, Field, Id, Problem, FLOW, INLINE,
};

fn build(blocks: impl IntoIterator<Item = BlockType>) -> Result<(), CatalogueError> {
    let builder = blocks
        .into_iter()
        .fold(Catalogue::starter(), nightfire::CatalogueBuilder::add);
    builder.build().map(drop)
}

/// The problem with one block that has these fields.
fn fields(fields: impl IntoIterator<Item = Field>) -> Option<Problem> {
    build([block("demo.a").group(FLOW).version(1, fields)])
        .err()
        .map(|error| error.problem)
}

fn problem(blocks: impl IntoIterator<Item = BlockType>) -> Problem {
    build(blocks)
        .expect_err("the declaration is at fault")
        .problem
}

#[test]
fn names() {
    let named = |name: &str| block(name).version(1, []);
    assert_eq!(build([named("demo.a")]), Ok(()));
    assert_eq!(problem([named("tip")]), Problem::MissingPrefix);
    assert_eq!(problem([named("Demo.a")]), Problem::MalformedName);
    let twice = [named("demo.a"), named("demo.a")];
    assert_eq!(problem(twice), Problem::Repeated("demo.a".into()));
    let grouped = named("demo.a").group("widgets");
    assert_eq!(problem([grouped]), Problem::MissingPrefix);
    let clash = [named("demo.a"), named("demo.b").group("demo.a")];
    assert_eq!(problem(clash), Problem::Repeated("demo.a".into()));

    let shared = Catalogue::starter()
        .add(named("demo.a"))
        .document(document("demo.a").version(1, []));
    let error = shared.build().expect_err("one name, two kinds");
    assert_eq!(error.problem, Problem::Repeated("demo.a".into()));
}

#[test]
fn versions() {
    let versions = |numbers: &[u32]| {
        numbers
            .iter()
            .fold(block("demo.a"), |block, n| block.version(*n, []))
    };
    assert_eq!(problem([versions(&[])]), Problem::NoVersions);
    assert_eq!(problem([versions(&[0])]), Problem::MissingVersion(1));
    assert_eq!(problem([versions(&[1, 3])]), Problem::MissingVersion(2));
    assert_eq!(problem([versions(&[1, 2])]), Problem::MissingUpgrade(1));
    assert_eq!(build([versions(&[3])]), Ok(()));
    let repeated = Problem::Repeated("version 1".into());
    assert_eq!(problem([versions(&[1, 1])]), repeated);
    assert_eq!(
        problem([versions(&[1]).upgrade(1, Ok)]),
        Problem::StrayVersion(1)
    );
    assert_eq!(
        problem([versions(&[1]).rule(2, |_, _| {})]),
        Problem::StrayVersion(2)
    );
}

/// The last version a type can declare still upgrades, and every larger one a
/// document names is newer.
#[test]
fn the_last_version() {
    let last = u32::MAX - 1;
    let versions = |from: u32, to: u32| {
        let block = block("demo.a").group(FLOW);
        block.version(from, []).version(to, []).upgrade(from, Ok)
    };
    assert_eq!(
        problem([versions(last, u32::MAX)]),
        Problem::VersionTooLarge(u32::MAX)
    );
    let catalogue = Catalogue::starter()
        .add(versions(last - 1, last))
        .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
        .build()
        .expect("the declarations fit together");
    let lesson = |version: &str| {
        format!(r#"{{"schema":"demo.lesson@1","body":[{{"type":"demo.a@{version}"}}]}}"#)
    };
    let older = lesson(&(last - 1).to_string());
    let checked = catalogue
        .check_bytes(older.as_bytes())
        .expect("it upgrades");
    let current = format!("demo.a@{last}");
    assert_eq!(checked.current()["body"][0]["type"], current.as_str());
    for newer in ["4294967295", "4294967296", "18446744073709551616"] {
        let refusal = catalogue
            .check_bytes(lesson(newer).as_bytes())
            .expect_err("it is newer");
        assert_eq!(refusal.causes[0].code, Code::VersionNewer, "{newer}");
    }
}

/// A type is at most 128 characters with every version it has.
#[test]
fn a_name_leaves_room_for_its_versions() {
    let name = format!("demo.{}", "a".repeat(121));
    let long = |to| {
        let block = block(&name).version(to - 1, []).version(to, []);
        block.upgrade(to - 1, Ok)
    };
    assert_eq!(build([long(9)]), Ok(()));
    assert_eq!(problem([long(10)]), Problem::NameTooLong(10));
    let document = document(&name).version(10, []);
    let error = Catalogue::starter().document(document).build();
    let error = error.expect_err("the document's type is too long");
    assert_eq!(error.problem, Problem::NameTooLong(10));
}

#[test]
fn field_rules() {
    assert_eq!(
        fields([required("kind", plain())]),
        Some(Problem::ReservedField)
    );
    assert_eq!(
        fields([required("Title", plain())]),
        Some(Problem::MalformedName)
    );
    let twice = [required("a", plain()), optional("a", inline())];
    assert_eq!(fields(twice), Some(Problem::Repeated("a".into())));
    assert_eq!(
        fields([optional("a", plain().min(0))]),
        Some(Problem::MinimumOnOptional)
    );
    assert_eq!(fields([required("a", plain().min(0))]), None);
    assert_eq!(fields([required("a", flag())]), Some(Problem::RequiredFlag));
    assert_eq!(
        fields([required("a", integer(1..=5).default(1))]),
        Some(Problem::DefaultOnRequired)
    );
    assert_eq!(
        fields([optional("a", integer(1..=5).default(6))]),
        Some(Problem::BadRange)
    );
    assert_eq!(
        fields([optional("a", choice(["x"]).default("y"))]),
        Some(Problem::BadRange)
    );
    assert_eq!(
        fields([required("a", plain().min(3).max(2))]),
        Some(Problem::BadRange)
    );
    assert_eq!(
        fields([required("a", plain().max(16_385))]),
        Some(Problem::LimitRaised(16_384))
    );
    assert_eq!(fields([required("a", choice([]))]), Some(Problem::NoWords));
    assert_eq!(
        fields([required("a", set(["x", "x"]))]),
        Some(Problem::Repeated("x".into()))
    );
}

#[test]
fn accept_lists_name_something() {
    let nothing = |name: &str| Some(Problem::AcceptsNothing(name.into()));
    assert_eq!(
        fields([required("a", children("demo.b"))]),
        nothing("demo.b")
    );
    assert_eq!(
        fields([required("a", inline().accepts(["demo.b"]))]),
        nothing("demo.b")
    );
    // No starter block goes in a sentence, so the group is empty until one does.
    assert_eq!(fields([required("a", children(INLINE))]), nothing(INLINE));
    assert_eq!(fields([required("a", inline())]), None);

    let page = document("demo.page").version(1, []).allow(["demo.b"]);
    let error = Catalogue::starter()
        .document(page)
        .build()
        .expect_err("allows nothing");
    assert_eq!(Some(error.problem), nothing("demo.b"));
}

#[test]
fn parts_and_variants() {
    let nest = |fields| parts([required("inner", parts(fields))]);
    assert_eq!(fields([required("a", nest(vec![]))]), None);
    let three = nest(vec![required("deepest", parts([]))]);
    assert_eq!(fields([required("a", three)]), Some(Problem::PartsTooDeep));
    // Parts inside a variant count too.
    let hidden = variants([("x", [required("b", nest(vec![]))])]);
    assert_eq!(
        fields([required("a", parts([required("v", hidden)]))]),
        Some(Problem::PartsTooDeep)
    );

    let disagree = variants([
        ("x", [required("body", children(FLOW))]),
        ("y", [required("body", inline())]),
    ]);
    assert_eq!(
        fields([required("a", disagree)]),
        Some(Problem::VariantsDisagree("body".into()))
    );
}

#[test]
fn short_forms_can_apply() {
    let body = || optional("body", children(FLOW));
    let short = |fields: Vec<Field>| parts(fields).short("body");
    assert_eq!(fields([required("a", short(vec![body()]))]), None);
    let broken = [
        short(vec![]),
        short(vec![optional("body", plain())]),
        short(vec![optional("body", children("rule"))]),
        short(vec![optional("body", children(FLOW).min(2))]),
        short(vec![body(), required("title", plain())]),
        short(vec![body()]).ids(Id::required()),
    ];
    for parts in broken {
        assert_eq!(fields([required("a", parts)]), Some(Problem::ShortForm));
    }
}

#[test]
fn a_block_can_be_finished() {
    let itself = |min| [required("a", children("demo.a").min(min))];
    assert_eq!(fields(itself(1)), Some(Problem::ContainsOnlyItself));
    assert_eq!(fields(itself(0)), None);
    assert_eq!(
        fields([required("a", children("demo.a").or("paragraph"))]),
        None
    );
    let pair = |name: &str, other: &str| {
        block(name).version(1, [required("a", parts([required("b", children(other))]))])
    };
    let pair = [pair("demo.a", "demo.b"), pair("demo.b", "demo.a")];
    assert_eq!(problem(pair), Problem::ContainsOnlyItself);
}

#[test]
fn references_name_something_current() {
    let to = |target| Some(Problem::UnknownTarget(target));
    let block_b = "block of type demo.b".to_owned();
    assert_eq!(
        fields([required("a", reference(to_block("demo.b")))]),
        to(block_b)
    );
    let cells = "part of table in \"rows.cells\"";
    assert_eq!(
        fields([required("a", reference(to_part("table", "rows.cells")))]),
        None
    );
    let missing = cells.replace("cells", "cell");
    assert_eq!(
        fields([required("a", reference(to_part("table", "rows.cell")))]),
        to(missing)
    );

    // The part was renamed, so a current reference to its old name would break.
    let renamed = |target: &str| {
        [
            block("demo.a").version(1, [required("a", reference(to_part("demo.b", target)))]),
            block("demo.b")
                .version(1, [required("old", parts([]))])
                .version(2, [required("new", parts([]))])
                .upgrade(1, Ok),
        ]
    };
    assert_eq!(build(renamed("new")), Ok(()));
    assert!(matches!(problem(renamed("old")), Problem::UnknownTarget(_)));
}

#[test]
fn a_host_field_is_proved_against_its_catalogue() {
    let catalogue = Catalogue::starter()
        .build()
        .expect("the starter blocks fit");
    let problem = |declared| catalogue.field(declared).expect_err("at fault").problem;
    assert_eq!(
        problem(field(children("demo.b"))),
        Problem::AcceptsNothing("demo.b".into())
    );
    assert_eq!(
        problem(field(inline()).max_depth(33)),
        Problem::LimitRaised(32)
    );
}

#[test]
fn an_error_names_its_place() {
    let error = build([block("demo.a").version(1, [optional("a", plain().min(0))])]);
    assert_eq!(
        error.expect_err("at fault").to_string(),
        "demo.a@1 a: an optional field cannot have a minimum of 0"
    );
}
