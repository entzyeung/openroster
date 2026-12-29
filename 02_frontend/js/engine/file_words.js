// Words that roster files from other programs use, for file.js. Add a word here when a ward's file has another one.
// The ward's own shift codes and names are looked at first, so "O" is the office day where the ward has one.
export const WORDS = {
  name: ['name', 'names', 'staff', 'staff name', 'employee', 'nurse', '姓名', '員工', '員工姓名', '名稱', '同事'],
  grade: ['grade', 'band', 'rank', 'role', 'post', 'job title', '職級', '職位', '級別'],
  off: ['', '-', '–', '—', '.', '/', 'o', 'off', 'do', 'd/o', 'day off', 'rd', 'rest', 'rest day', 'r', '休', '休息', '例', '例假'],
  away: ['al', 'a/l', 'leave', 'annual leave', 'x', 'na', 'n/a', 'sl', 's/l', 'sick', 'study', 'sd', 'st', 'study day', 'ml', 'mat', 'ph', 'bh', 'co', 'toil', '年假', '假', '病假', '進修', '進修日', '公假', '補假'],
  months: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
  weekdays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'mon', 'tues', 'tue', 'wed', 'thurs', 'thur', 'thu', 'fri', 'sat', 'sun'],
};
