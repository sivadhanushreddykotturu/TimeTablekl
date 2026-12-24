/** Gives subjects that have no short name yet one made from the course name ERP sends with attendance. */
export function autoNameSubjects(attendance) {
  try {
    const saved = JSON.parse(localStorage.getItem("subjectMappings") || "{}");
    let changed = false;

    attendance.forEach((item) => {
      const code = item.course_code ?? item.Coursecode ?? "";
      const name = item.course_name ?? item.Coursedesc ?? "";
      if (!code || !name) return;
      const match = code.match(/^[A-Za-z0-9]+/);
      const mainCode = match ? match[0] : code;
      if (saved[mainCode]) return;

      const words = name.trim().split(/\s+/);
      const short =
        words.length === 1
          ? words[0].substring(0, 5).toUpperCase()
          : words
              .filter((w) => !["AND", "OF", "THE", "IN", "FOR", "TO"].includes(w.toUpperCase()) && !/^[0-9]+$/.test(w) && /^[A-Za-z0-9]/.test(w))
              .map((w) => w[0].toUpperCase())
              .join("")
              .substring(0, 5);
      if (short) {
        saved[mainCode] = short;
        changed = true;
      }
    });

    if (changed) localStorage.setItem("subjectMappings", JSON.stringify(saved));
  } catch (err) {
    console.error("Error auto-mapping subjects:", err);
  }
}
