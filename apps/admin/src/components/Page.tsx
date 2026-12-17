import styles from "./Page.module.css";

/** Page title row: title + optional description on the left, actions on the right. */
export function PageHeader({
  title,
  description,
  meta,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.headerText}>
        <h1 className={styles.title}>{title}</h1>
        {description && <p className={styles.description}>{description}</p>}
        {meta && <div className={styles.meta}>{meta}</div>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}

/** A titled surface. `flush` drops the inner padding (for tables/lists that bring their own). */
export function Section({
  title,
  extra,
  children,
  flush = false,
  tone,
}: {
  title?: React.ReactNode;
  extra?: React.ReactNode;
  children: React.ReactNode;
  flush?: boolean;
  tone?: "danger";
}) {
  return (
    <section className={`${styles.section} ${tone === "danger" ? styles.danger : ""}`}>
      {(title || extra) && (
        <div className={styles.sectionHead}>
          {title && <h2 className={styles.sectionTitle}>{title}</h2>}
          {extra && <div className={styles.sectionExtra}>{extra}</div>}
        </div>
      )}
      <div className={flush ? undefined : styles.sectionBody}>{children}</div>
    </section>
  );
}
