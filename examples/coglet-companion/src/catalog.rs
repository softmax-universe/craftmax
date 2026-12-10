use coglet_db::{Catalog, CellType, Column, Mode, Statement, TypedStatement};
pub fn approved() -> Result<Catalog, String> {
    fn kind(s: &str) -> CellType {
        match s {
            "text" => CellType::Text,
            "int64" => CellType::Integer,
            "nullable_text" => CellType::NullableText,
            "nullable_int64" => CellType::NullableInteger,
            _ => unreachable!("pinned catalog type"),
        }
    }
    Catalog::approve_typed(
        coglet_factory::catalog::STATEMENTS
            .iter()
            .map(|s| {
                let mut statement = Statement::new(
                    s.id,
                    s.sql,
                    if s.mode == "read" {
                        Mode::Read
                    } else {
                        Mode::Write
                    },
                    s.parameters.len(),
                );
                if let Some(n) = s.expected_affected {
                    statement = statement.expect_affected(n);
                }
                TypedStatement {
                    statement,
                    parameters: s.parameters.iter().map(|s| kind(s)).collect(),
                    columns: s
                        .columns
                        .iter()
                        .map(|(name, t)| Column {
                            name: (*name).into(),
                            kind: kind(t),
                        })
                        .collect(),
                    tables: std::iter::once(s.table)
                        .chain(s.read_dependencies.iter().copied())
                        .map(str::to_string)
                        .collect(),
                    order: s.order.iter().map(|s| (*s).into()).collect(),
                }
            })
            .collect(),
    )
}
