const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const newEmployee = await prisma.employee.create({
    data: {
      employeeName: "Admin User",
      department: "Management",
      email: "admin@digientry.com",
      phone: "555-0100"
    }
  });
  console.log("Successfully hired:", newEmployee);
}

main()
  .catch(e => console.error(e))
  .finally(async () => await prisma.$disconnect());
  