//! Generates `catalogue.json`, TypeScript types, and JSON Schemas.

use std::{env, fs, process};

use nightfire::{Catalogue, Generator};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let (catalogue_path, out_dir) = match args.as_slice() {
        [out] => (None, out.as_str()),
        [flag, path, out] if flag == "--catalogue" => (Some(path.as_str()), out.as_str()),
        _ => {
            eprintln!("usage: nightfire-generate [--catalogue <catalogue.json>] <out-dir>");
            process::exit(2);
        }
    };

    let generated = if let Some(path) = catalogue_path {
        let bytes = fs::read(path).unwrap_or_else(|error| {
            eprintln!("failed to read {path}: {error}");
            process::exit(1);
        });
        let loaded = Catalogue::from_json(&bytes).unwrap_or_else(|error| {
            eprintln!("failed to load {path}: {error}");
            process::exit(1);
        });
        let mut generator = Generator::new(&loaded.catalogue);
        for (name, field) in loaded.fields {
            generator = generator.field(name, field);
        }
        generator.generate()
    } else {
        let catalogue = Catalogue::starter()
            .build()
            .expect("starter catalogue always builds");
        catalogue.generate()
    };

    if let Err(error) = generated.write_to(out_dir) {
        eprintln!("failed to write generated files to {out_dir}: {error}");
        process::exit(1);
    }
}
